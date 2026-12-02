import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { StorageService } from './storage.service';

const config = (overrides: Partial<Record<keyof Env, unknown>> = {}) => {
  const values: Partial<Record<keyof Env, unknown>> = {
    S3_ENDPOINT: 'http://localhost:9000',
    S3_BUCKET: 'suddenattack',
    S3_ACCESS_KEY: 'key',
    S3_SECRET_KEY: 'secret',
    S3_PUBLIC_URL: 'http://localhost:9000/suddenattack/',
    S3_REGION: 'us-east-1',
    S3_FORCE_PATH_STYLE: true,
    ...overrides,
  };
  return { get: (key: keyof Env) => values[key] } as unknown as ConfigService<Env, true>;
};

describe('StorageService', () => {
  const storage = new StorageService(config());

  afterAll(() => storage.onModuleDestroy());

  it('monta a URL pública a partir da chave', () => {
    expect(storage.publicUrl('avatar/u1/a.png')).toBe(
      'http://localhost:9000/suddenattack/avatar/u1/a.png',
    );
  });

  it('extrai a chave só de URLs do próprio bucket', () => {
    expect(storage.keyFromPublicUrl('http://localhost:9000/suddenattack/avatar/u1/a.png')).toBe(
      'avatar/u1/a.png',
    );
    expect(storage.keyFromPublicUrl('https://images.unsplash.com/photo-1')).toBeNull();
    expect(
      storage.keyFromPublicUrl('http://localhost:9000/outro-bucket/avatar/u1/a.png'),
    ).toBeNull();
    expect(storage.keyFromPublicUrl('http://localhost:9000/suddenattack/')).toBeNull();
    expect(
      storage.keyFromPublicUrl('http://localhost:9000/suddenattack/avatar/../banner/x.png'),
    ).toBeNull();
    expect(storage.keyFromPublicUrl('http://localhost:9000/suddenattack/a.png?x=1')).toBeNull();
  });

  it('gera URL de PUT assinando Content-Type e Content-Length, sem checksum', async () => {
    const url = new URL(await storage.presignPut('avatar/u1/a.png', 'image/png', 1234, 300));

    expect(url.origin + url.pathname).toBe('http://localhost:9000/suddenattack/avatar/u1/a.png');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-SignedHeaders')?.split(';')).toEqual(
      expect.arrayContaining(['content-length', 'content-type', 'host']),
    );
    expect([...url.searchParams.keys()].some((k) => k.toLowerCase().includes('checksum'))).toBe(
      false,
    );
  });
});
