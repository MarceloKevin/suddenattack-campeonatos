import type { AuthUser } from '../../common/auth/auth-user';
import { AppException } from '../../common/errors/app.exception';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import type { StorageService } from '../../infra/storage/storage.service';
import { UploadsService } from './uploads.service';

const NOW = new Date('2026-10-31T22:00:00.000Z');
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const owner: AuthUser = { id: 'user-1', sessionId: 's', nickname: 'KEVUZIN', userType: 'player' };
const PUBLIC = 'http://s3/bucket';

async function expectAppError(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppException);
  expect((error as AppException).code).toBe(code);
}

describe('UploadsService', () => {
  const prisma = {
    upload: { create: jest.fn(), findUnique: jest.fn(), delete: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const storage = {
    publicUrl: jest.fn((key: string) => `${PUBLIC}/${key}`),
    keyFromPublicUrl: jest.fn((url: string) =>
      url.startsWith(`${PUBLIC}/`) ? url.slice(PUBLIC.length + 1) : null,
    ),
    presignPut: jest.fn(),
    headObject: jest.fn(),
    readPrefix: jest.fn(),
    deleteObject: jest.fn(),
  };
  const service = new UploadsService(
    prisma as unknown as PrismaService,
    storage as unknown as StorageService,
    { now: () => new Date(NOW) },
  );

  beforeEach(() => {
    jest.clearAllMocks();
    storage.presignPut.mockResolvedValue('http://s3/bucket/key?X-Amz-Signature=abc');
    prisma.upload.create.mockResolvedValue({ id: 'upload-1' });
  });

  describe('presign', () => {
    it('registra o upload e devolve a URL de envio', async () => {
      const result = await service.presign(owner, {
        kind: 'avatar',
        mimeType: 'image/webp',
        size: 1000,
      });

      const key = (storage.presignPut.mock.calls[0] as [string])[0];
      expect(key).toMatch(/^avatar\/user-1\/[0-9a-f-]{36}\.webp$/);
      expect(storage.presignPut).toHaveBeenCalledWith(key, 'image/webp', 1000, 300);
      expect(prisma.upload.create).toHaveBeenCalledWith({
        data: {
          ownerId: 'user-1',
          key,
          url: `${PUBLIC}/${key}`,
          kind: 'avatar',
          mimeType: 'image/webp',
          size: 1000,
        },
        select: { id: true },
      });
      expect(result).toEqual({
        uploadId: 'upload-1',
        uploadUrl: 'http://s3/bucket/key?X-Amz-Signature=abc',
        method: 'PUT',
        headers: { 'Content-Type': 'image/webp' },
        publicUrl: `${PUBLIC}/${key}`,
        key,
        expiresAt: '2026-10-31T22:05:00.000Z',
      });
    });
  });

  describe('assertUsableUpload', () => {
    const url = `${PUBLIC}/avatar/user-1/a.png`;
    const upload = {
      id: 'upload-1',
      ownerId: 'user-1',
      kind: 'avatar',
      key: 'avatar/user-1/a.png',
      mimeType: 'image/png',
      size: 500,
    };

    beforeEach(() => {
      prisma.upload.findUnique.mockResolvedValue(upload);
      storage.headObject.mockResolvedValue({ contentType: 'image/png', contentLength: 500 });
      storage.readPrefix.mockResolvedValue(PNG);
    });

    it('aceita upload próprio, enviado e com o conteúdo declarado', async () => {
      await expect(service.assertUsableUpload(url, 'user-1', 'avatar')).resolves.toBeUndefined();
      expect(prisma.upload.findUnique).toHaveBeenCalledWith({
        where: { key: 'avatar/user-1/a.png' },
      });
    });

    it.each([
      ['URL de fora do bucket', 'https://images.unsplash.com/x.png', 'user-1', 'avatar'],
      ['upload de outro usuário', url, 'user-2', 'avatar'],
      ['kind diferente (avatar usado como banner)', url, 'user-1', 'banner'],
    ] as const)('recusa %s', async (_label, value, ownerId, kind) => {
      await expectAppError(service.assertUsableUpload(value, ownerId, kind), 'UPLOAD_INVALID');
    });

    it('recusa chave sem registro na tabela Upload', async () => {
      prisma.upload.findUnique.mockResolvedValue(null);

      await expectAppError(service.assertUsableUpload(url, 'user-1', 'avatar'), 'UPLOAD_INVALID');
    });

    it('arquivo ainda não enviado', async () => {
      storage.headObject.mockResolvedValue(null);

      await expectAppError(service.assertUsableUpload(url, 'user-1', 'avatar'), 'UPLOAD_NOT_SENT');
    });

    it.each([
      ['tamanho diferente', { contentType: 'image/png', contentLength: 501 }, PNG],
      ['tipo diferente', { contentType: 'text/html', contentLength: 500 }, PNG],
      [
        'conteúdo que não é PNG',
        { contentType: 'image/png', contentLength: 500 },
        Uint8Array.from([0x3c, 0x68, 0x74, 0x6d, 0x6c]),
      ],
    ])('recusa arquivo com %s', async (_label, head, prefix) => {
      storage.headObject.mockResolvedValue(head);
      storage.readPrefix.mockResolvedValue(prefix);

      await expectAppError(service.assertUsableUpload(url, 'user-1', 'avatar'), 'UPLOAD_INVALID');
    });
  });

  describe('cleanupOrphans', () => {
    it('apaga objeto e registro dos órfãos com mais de 24 h', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([
          { id: 'o1', key: 'avatar/u/1.png' },
          { id: 'o2', key: 'banner/u/2.png' },
        ])
        .mockResolvedValueOnce([]);

      await expect(service.cleanupOrphans()).resolves.toEqual({ deleted: 2, failed: 0 });

      expect(storage.deleteObject).toHaveBeenCalledWith('avatar/u/1.png');
      expect(storage.deleteObject).toHaveBeenCalledWith('banner/u/2.png');
      expect(prisma.upload.delete).toHaveBeenCalledWith({ where: { id: 'o1' } });
      const [, cutoff] = prisma.$queryRaw.mock.calls[0] as [unknown, Date];
      expect(cutoff).toEqual(new Date('2026-10-30T22:00:00.000Z'));
    });

    it('mantém o registro se o objeto não puder ser apagado e não tenta de novo na mesma execução', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 'o1', key: 'avatar/u/1.png' }])
        .mockResolvedValueOnce([]);
      storage.deleteObject.mockRejectedValueOnce(new Error('S3 fora do ar'));

      await expect(service.cleanupOrphans()).resolves.toEqual({ deleted: 0, failed: 1 });
      expect(prisma.upload.delete).not.toHaveBeenCalled();
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });
  });
});
