import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  HealthCheckService,
  PrismaHealthIndicator,
  type HealthCheckResult,
} from '@nestjs/terminus';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { HealthResponse } from './dto/health-response.dto';
import { RedisHealthIndicator } from './redis.health';
import { StorageHealthIndicator } from './storage.health';

export const HEALTH_CHECK_TIMEOUT_MS = 3000;

@Injectable()
export class HealthService {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaIndicator: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
    private readonly redisIndicator: RedisHealthIndicator,
    private readonly storageIndicator: StorageHealthIndicator,
  ) {}

  async check(): Promise<HealthResponse> {
    try {
      await this.health.check([
        () =>
          this.prismaIndicator.pingCheck('database', this.prisma, {
            timeout: HEALTH_CHECK_TIMEOUT_MS,
          }),
        () => this.redisIndicator.pingCheck('redis', HEALTH_CHECK_TIMEOUT_MS),
        () => this.storageIndicator.bucketCheck('storage', HEALTH_CHECK_TIMEOUT_MS),
      ]);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        const result = error.getResponse() as HealthCheckResult;
        throw new AppException(Errors.HEALTH_CHECK_FAILED(Object.keys(result.error ?? {})), {
          cause: result.error,
        });
      }
      throw error;
    }

    return { status: 'ok', checks: { database: 'up', redis: 'up', storage: 'up' } };
  }
}
