import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QueueOptions } from 'bullmq';
import type { Env } from '../../config/env';

/**
 * Conexão do BullMQ. É separada do REDIS_CLIENT da API: os workers precisam de
 * `maxRetriesPerRequest: null` (comandos bloqueantes), enquanto a API falha rápido sem Redis.
 */
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): QueueOptions => {
        const url: string = config.get('REDIS_URL', { infer: true });
        return { connection: { url, maxRetriesPerRequest: null }, prefix: 'bull' };
      },
    }),
  ],
})
export class QueueModule {}
