import { getQueueToken } from '@nestjs/bullmq';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { StorageService } from '../src/infra/storage/storage.service';
import {
  CLEANUP_ORPHANS_CRON,
  CLEANUP_ORPHANS_SCHEDULER,
  UPLOADS_QUEUE,
} from '../src/modules/uploads/uploads.processor';
import { UploadsService } from '../src/modules/uploads/uploads.service';
import { createTestApp } from './utils/create-test-app';

/** PNG 1×1 válido. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

interface Presigned {
  uploadId: string;
  uploadUrl: string;
  method: 'PUT';
  headers: { 'Content-Type': string };
  publicUrl: string;
  key: string;
  expiresAt: string;
}

describe('Uploads (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let redis: Redis;
  const run = randomUUID().slice(0, 6);
  let seq = 0;
  let alice: { id: string; token: string };
  let bob: { id: string; token: string };

  const api = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, body?: object) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      payload: body,
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
    });

  const register = async () => {
    seq += 1;
    const res = await api('POST', '/auth/register', undefined, {
      name: 'Jogador Upload',
      nickname: `up${run}_${seq}`,
      email: `uploads_${run}_${seq}@test.local`,
      password: 'senha123',
    });
    const json = res.json<{ accessToken: string; user: { id: string } }>();
    return { id: json.user.id, token: json.accessToken };
  };

  const presign = async (token: string, kind: string, body: Buffer, mimeType = 'image/png') => {
    const res = await api('POST', '/uploads/presign', token, { kind, mimeType, size: body.length });
    expect(res.statusCode).toBe(201);
    return res.json<Presigned>();
  };

  /** PUT real no MinIO, como o navegador faria. */
  const put = (
    presigned: Presigned,
    body: Buffer,
    contentType = presigned.headers['Content-Type'],
  ) =>
    fetch(presigned.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: new Uint8Array(body),
    });

  const clearThrottle = async () => {
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    redis = app.get<Redis>(REDIS_CLIENT);
    await clearThrottle();
    alice = await register();
    bob = await register();
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `uploads_${run}_` } },
      select: { id: true, uploads: { select: { key: true } } },
    });
    for (const key of users.flatMap((u) => u.uploads.map((x) => x.key))) {
      await storage.deleteObject(key);
    }
    await prisma.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
    await clearThrottle();
    await app.close();
  });

  it('presign → PUT → PATCH /users/me com a publicUrl', async () => {
    const presigned = await presign(alice.token, 'avatar', PNG);
    expect(presigned).toMatchObject({
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      key: expect.stringMatching(new RegExp(`^avatar/${alice.id}/[0-9a-f-]{36}\\.png$`)) as unknown,
    });
    expect(presigned.publicUrl).toBe(storage.publicUrl(presigned.key));
    expect(await prisma.upload.findUnique({ where: { id: presigned.uploadId } })).toMatchObject({
      ownerId: alice.id,
      kind: 'avatar',
      size: PNG.length,
    });

    const upload = await put(presigned, PNG);
    expect(upload.status).toBe(200);

    const publicRead = await fetch(presigned.publicUrl);
    expect(publicRead.status).toBe(200);
    expect(publicRead.headers.get('content-type')).toBe('image/png');

    const res = await api('PATCH', '/users/me', alice.token, { avatarUrl: presigned.publicUrl });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ avatarUrl: presigned.publicUrl });

    // Reenviar o mesmo valor (formulário completo) continua aceito.
    const again = await api('PATCH', '/users/me', alice.token, {
      name: 'Alice',
      avatarUrl: presigned.publicUrl,
    });
    expect(again.statusCode).toBe(200);
  });

  it('o MinIO recusa arquivo com tamanho ou tipo diferente do declarado', async () => {
    const presigned = await presign(alice.token, 'feed_image', PNG);

    expect((await put(presigned, Buffer.concat([PNG, Buffer.from([0])]))).status).toBe(403);
    expect((await put(presigned, PNG, 'image/jpeg')).status).toBe(403);
  });

  it('recusa imagem que não é upload próprio, do kind certo e já enviado', async () => {
    const external = await api('PATCH', '/users/me', bob.token, {
      avatarUrl: 'https://images.unsplash.com/photo-1?w=150',
    });
    expect(external.statusCode).toBe(422);
    expect(external.json()).toEqual({
      statusCode: 422,
      code: 'UPLOAD_INVALID',
      message: 'Imagem inválida. Envie a imagem pelo upload da plataforma.',
    });

    const alicesUpload = await presign(alice.token, 'avatar', PNG);
    await put(alicesUpload, PNG);
    expect(
      (await api('PATCH', '/users/me', bob.token, { avatarUrl: alicesUpload.publicUrl })).json(),
    ).toMatchObject({ code: 'UPLOAD_INVALID' });

    const avatarAsBanner = await presign(bob.token, 'avatar', PNG);
    await put(avatarAsBanner, PNG);
    expect(
      (await api('PATCH', '/users/me', bob.token, { bannerUrl: avatarAsBanner.publicUrl })).json(),
    ).toMatchObject({ code: 'UPLOAD_INVALID' });

    const notSent = await presign(bob.token, 'banner', PNG);
    expect(
      (await api('PATCH', '/users/me', bob.token, { bannerUrl: notSent.publicUrl })).json(),
    ).toMatchObject({ code: 'UPLOAD_NOT_SENT' });
  });

  it('recusa arquivo cujo conteúdo não é a imagem declarada', async () => {
    const fake = Buffer.from('<html><script>alert(1)</script></html>');
    const presigned = await presign(bob.token, 'avatar', fake);
    expect((await put(presigned, fake)).status).toBe(200);

    const res = await api('PATCH', '/users/me', bob.token, { avatarUrl: presigned.publicUrl });
    expect(res.json()).toMatchObject({ code: 'UPLOAD_INVALID' });
  });

  it('valida tipo e tamanho no presign', async () => {
    const gif = await api('POST', '/uploads/presign', alice.token, {
      kind: 'avatar',
      mimeType: 'image/gif',
      size: 100,
    });
    expect(gif.statusCode).toBe(400);
    expect(gif.json()).toMatchObject({ message: 'mimeType: Envie uma imagem PNG, JPEG ou WebP.' });

    const tooBig = await api('POST', '/uploads/presign', alice.token, {
      kind: 'avatar',
      mimeType: 'image/jpeg',
      size: 3 * 1024 * 1024,
    });
    expect(tooBig.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'size: A imagem pode ter no máximo 2 MB.',
    });

    const feed = await api('POST', '/uploads/presign', alice.token, {
      kind: 'feed_image',
      mimeType: 'image/jpeg',
      size: 3 * 1024 * 1024,
    });
    expect(feed.statusCode).toBe(201);

    expect(
      (
        await api('POST', '/uploads/presign', undefined, {
          kind: 'avatar',
          mimeType: 'image/png',
          size: 10,
        })
      ).statusCode,
    ).toBe(401);
  });

  it('limpeza apaga só uploads órfãos com mais de 24 h', async () => {
    const dayAgo = new Date(Date.now() - 25 * 3_600_000);
    const oldOrphan = await presign(bob.token, 'feed_image', PNG);
    await put(oldOrphan, PNG);
    const oldNeverSent = await presign(bob.token, 'feed_image', PNG);
    const recentOrphan = await presign(bob.token, 'feed_image', PNG);
    await put(recentOrphan, PNG);
    const oldInUse = await presign(bob.token, 'avatar', PNG);
    await put(oldInUse, PNG);
    await api('PATCH', '/users/me', bob.token, { avatarUrl: oldInUse.publicUrl });
    await prisma.upload.updateMany({
      where: { id: { in: [oldOrphan.uploadId, oldNeverSent.uploadId, oldInUse.uploadId] } },
      data: { createdAt: dayAgo },
    });

    const result = await app.get(UploadsService).cleanupOrphans();

    expect(result.deleted).toBeGreaterThanOrEqual(2);
    const remaining = await prisma.upload.findMany({
      where: {
        id: {
          in: [oldOrphan.uploadId, oldNeverSent.uploadId, recentOrphan.uploadId, oldInUse.uploadId],
        },
      },
      select: { id: true },
    });
    expect(remaining.map((u) => u.id).sort()).toEqual(
      [recentOrphan.uploadId, oldInUse.uploadId].sort(),
    );
    expect(await storage.headObject(oldOrphan.key)).toBeNull();
    expect(await storage.headObject(oldInUse.key)).not.toBeNull();
  });

  it('o job diário de limpeza fica agendado no BullMQ', async () => {
    const queue = app.get<Queue>(getQueueToken(UPLOADS_QUEUE));

    const scheduler = await queue.getJobScheduler(CLEANUP_ORPHANS_SCHEDULER);

    expect(scheduler).toMatchObject({ pattern: CLEANUP_ORPHANS_CRON, tz: 'America/Sao_Paulo' });
  });
});
