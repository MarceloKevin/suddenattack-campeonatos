import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../../config/env';
import { REDIS_CLIENT } from './redis.constants';

async function createRedisClient(url: string): Promise<Redis> {
  const logger = new Logger('Redis');
  // Sem fila offline: com o Redis fora do ar os comandos falham na hora (health check, cache)
  // em vez de ficarem pendurados até a reconexão.
  const client = new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 5000,
  });

  let lastError: string | undefined;
  client.on('ready', () => {
    if (lastError) logger.log('Conexão com o Redis restabelecida.');
    lastError = undefined;
  });
  client.on('error', (error: Error) => {
    if (error.message === lastError) return;
    lastError = error.message;
    logger.warn(`Falha na conexão com o Redis: ${error.message}`);
  });

  // Espera a primeira conexão para os comandos não falharem logo após o boot. Se o Redis estiver
  // fora, a API sobe mesmo assim (o erro já foi logado), o ioredis segue reconectando e o health
  // check reporta a falha.
  await client.connect().catch(() => undefined);

  return client;
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        createRedisClient(config.get('REDIS_URL', { infer: true })),
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}
