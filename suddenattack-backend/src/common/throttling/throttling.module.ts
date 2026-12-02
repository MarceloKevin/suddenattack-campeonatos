import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../../infra/redis/redis.constants';
import { RedisThrottlerStorage } from './redis-throttler.storage';

/**
 * Rate limit por rota: aplique `@UseGuards(ThrottlerGuard)` + `@Throttle({ default: { limit, ttl } })`.
 * O ThrottlerGuard não é global de propósito.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [REDIS_CLIENT],
      useFactory: (redis: Redis) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 60 }],
        storage: new RedisThrottlerStorage(redis),
      }),
    }),
  ],
})
export class ThrottlingModule {}
