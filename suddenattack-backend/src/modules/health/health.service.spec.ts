import { ServiceUnavailableException } from '@nestjs/common';
import type {
  HealthCheckResult,
  HealthCheckService,
  HealthIndicatorFunction,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import { AppException } from '../../common/errors/app.exception';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { HEALTH_CHECK_TIMEOUT_MS, HealthService } from './health.service';
import type { RedisHealthIndicator } from './redis.health';
import type { StorageHealthIndicator } from './storage.health';

describe('HealthService', () => {
  const prisma = {} as PrismaService;
  const prismaIndicator = {
    pingCheck: jest.fn().mockResolvedValue({ database: { status: 'up' } }),
  };
  const redisIndicator = {
    pingCheck: jest.fn().mockResolvedValue({ redis: { status: 'up' } }),
  };
  const storageIndicator = {
    bucketCheck: jest.fn().mockResolvedValue({ storage: { status: 'up' } }),
  };
  const health = { check: jest.fn() };

  const service = new HealthService(
    health as unknown as HealthCheckService,
    prismaIndicator as unknown as PrismaHealthIndicator,
    prisma,
    redisIndicator as unknown as RedisHealthIndicator,
    storageIndicator as unknown as StorageHealthIndicator,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    health.check.mockImplementation(async (indicators: HealthIndicatorFunction[]) => {
      for (const indicator of indicators) {
        await indicator();
      }
      return { status: 'ok', info: {}, error: {}, details: {} } satisfies HealthCheckResult;
    });
  });

  it('retorna ok quando banco, Redis e S3 respondem', async () => {
    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up', storage: 'up' },
    });
  });

  it('verifica banco, Redis e bucket com timeout', async () => {
    await service.check();

    expect(prismaIndicator.pingCheck).toHaveBeenCalledWith('database', prisma, {
      timeout: HEALTH_CHECK_TIMEOUT_MS,
    });
    expect(redisIndicator.pingCheck).toHaveBeenCalledWith('redis', HEALTH_CHECK_TIMEOUT_MS);
    expect(storageIndicator.bucketCheck).toHaveBeenCalledWith('storage', HEALTH_CHECK_TIMEOUT_MS);
  });

  it('lança HEALTH_CHECK_FAILED listando as dependências fora do ar', async () => {
    const failed: HealthCheckResult = {
      status: 'error',
      info: { database: { status: 'up' } },
      error: { redis: { status: 'down', message: 'Connection is closed.' } },
      details: {},
    };
    health.check.mockRejectedValue(new ServiceUnavailableException(failed));

    const error = await service.check().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).getResponse()).toEqual({
      statusCode: 503,
      code: 'HEALTH_CHECK_FAILED',
      message: 'Serviço indisponível: redis fora do ar.',
    });
  });

  it('repassa erros inesperados', async () => {
    const unexpected = new Error('bug');
    health.check.mockRejectedValue(unexpected);

    await expect(service.check()).rejects.toBe(unexpected);
  });
});
