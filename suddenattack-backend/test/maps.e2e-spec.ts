import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { StorageService } from '../src/infra/storage/storage.service';
import { createTestApp } from './utils/create-test-app';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

interface MapBody {
  id: string;
  name: string;
  imageUrl: string;
  active: boolean;
}

describe('Maps (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let redis: Redis;
  const run = randomUUID().slice(0, 6);
  let seq = 0;
  let admin: { id: string; token: string };
  let player: { id: string; token: string };
  const mapName = (label: string) => `Mapa ${label} ${run}`;

  const api = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    token?: string,
    body?: object,
  ) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      payload: body,
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
    });

  const register = async () => {
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
    seq += 1;
    const res = await api('POST', '/auth/register', undefined, {
      name: 'Jogador Mapas',
      nickname: `m${run}_${seq}`,
      email: `maps_${run}_${seq}@test.local`,
      password: 'senha123',
    });
    const json = res.json<{ accessToken: string; user: { id: string } }>();
    return { id: json.user.id, token: json.accessToken };
  };

  /** Envia uma imagem kind=map_image como o frontend faria e devolve a publicUrl. */
  const uploadMapImage = async (token: string) => {
    const presign = await api('POST', '/uploads/presign', token, {
      kind: 'map_image',
      mimeType: 'image/png',
      size: PNG.length,
    });
    const { uploadUrl, publicUrl } = presign.json<{ uploadUrl: string; publicUrl: string }>();
    const put = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: new Uint8Array(PNG),
    });
    expect(put.status).toBe(200);
    return publicUrl;
  };

  const listNames = async (query = '', token?: string) =>
    (await api('GET', `/maps${query}`, token))
      .json<{ items: MapBody[] }>()
      .items.map((m) => m.name);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    redis = app.get<Redis>(REDIS_CLIENT);
    admin = await register();
    player = await register();
    await prisma.user.update({ where: { id: admin.id }, data: { userType: 'admin' } });
  });

  afterAll(async () => {
    await prisma.gameMap.deleteMany({ where: { name: { endsWith: ` ${run}` } } });
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `maps_${run}_` } },
      select: { id: true, uploads: { select: { key: true } } },
    });
    for (const key of users.flatMap((u) => u.uploads.map((x) => x.key))) {
      await storage.deleteObject(key);
    }
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('catálogo é público', async () => {
    const res = await api('GET', '/maps');

    expect(res.statusCode).toBe(200);
    expect(res.json<{ items: MapBody[] }>().items.every((m) => m.active)).toBe(true);
  });

  it('admin cria, renomeia, desativa e reativa um mapa', async () => {
    const imageUrl = await uploadMapImage(admin.token);

    const created = await api('POST', '/maps', admin.token, {
      name: `  ${mapName('Cross')}  `,
      imageUrl,
    });
    expect(created.statusCode).toBe(201);
    const map = created.json<MapBody>();
    expect(map).toMatchObject({ name: mapName('Cross'), imageUrl, active: true });
    expect(await listNames()).toContain(mapName('Cross'));

    const renamed = await api('PATCH', `/maps/${map.id}`, admin.token, {
      name: mapName('Crossport'),
    });
    expect(renamed.json<MapBody>()).toMatchObject({ name: mapName('Crossport'), imageUrl });

    expect((await api('DELETE', `/maps/${map.id}`, admin.token)).statusCode).toBe(204);
    expect((await api('DELETE', `/maps/${map.id}`, admin.token)).statusCode).toBe(204);
    expect(await listNames()).not.toContain(mapName('Crossport'));
    expect(await listNames('?includeInactive=true', admin.token)).toContain(mapName('Crossport'));
    expect(await prisma.gameMap.count({ where: { id: map.id } })).toBe(1);

    const reactivated = await api('PATCH', `/maps/${map.id}`, admin.token, { active: true });
    expect(reactivated.json<MapBody>().active).toBe(true);

    const actions = await prisma.auditLog.findMany({
      where: { entityId: map.id },
      orderBy: { createdAt: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'map.created',
      'map.updated',
      'map.deactivated',
      'map.updated',
    ]);
  });

  it('nome único com a normalização do frontend (maiúsculas, espaço, _ e -)', async () => {
    const imageUrl = await uploadMapImage(admin.token);
    expect(
      (await api('POST', '/maps', admin.token, { name: mapName('Old Town'), imageUrl })).statusCode,
    ).toBe(201);

    const variant = mapName('old_town').toUpperCase().replace(/ /g, '-');
    const duplicate = await api('POST', '/maps', admin.token, { name: variant, imageUrl });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toEqual({
      statusCode: 409,
      code: 'MAP_NAME_TAKEN',
      message: 'Já existe um mapa com esse nome.',
    });
  });

  it('validações com as mensagens do frontend', async () => {
    const noImage = await api('POST', '/maps', admin.token, { name: mapName('Sem imagem') });
    expect(noImage.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'imageUrl: Adicione uma imagem do mapa.',
    });

    const noName = await api('POST', '/maps', admin.token, {
      name: ' ',
      imageUrl: 'https://x/y.png',
    });
    expect(noName.json()).toMatchObject({ message: 'name: Informe o nome do mapa.' });

    const external = await api('POST', '/maps', admin.token, {
      name: mapName('Externa'),
      imageUrl: 'https://images.unsplash.com/photo-1',
    });
    expect(external.json()).toMatchObject({ statusCode: 422, code: 'UPLOAD_INVALID' });

    expect((await api('PATCH', '/maps/nao-existe', admin.token, { active: true })).json()).toEqual({
      statusCode: 404,
      code: 'MAP_NOT_FOUND',
      message: 'Mapa não encontrado.',
    });
  });

  it('escrita exige admin', async () => {
    const body = { name: mapName('Proibido'), imageUrl: 'https://x/y.png' };

    expect((await api('POST', '/maps', undefined, body)).statusCode).toBe(401);
    const forbidden = await api('POST', '/maps', player.token, body);
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json()).toMatchObject({ code: 'FORBIDDEN' });

    const [anyMap] = (await api('GET', '/maps')).json<{ items: MapBody[] }>().items;
    expect(
      (await api('PATCH', `/maps/${anyMap!.id}`, player.token, { active: false })).statusCode,
    ).toBe(403);
    expect((await api('DELETE', `/maps/${anyMap!.id}`, player.token)).statusCode).toBe(403);
    expect((await api('GET', '/maps?includeInactive=true', player.token)).statusCode).toBe(403);
  });
});
