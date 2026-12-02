import './config/zod-locale';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp, createFastifyAdapter } from './app.setup';
import { API_PREFIX, DOCS_PATH } from './common/http/api-prefix';
import { InvalidEnvironmentError, type Env } from './config/env';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, createFastifyAdapter(), {
    bufferLogs: true,
    abortOnError: false,
  });
  const logger = app.get(Logger);
  app.useLogger(logger);

  await configureApp(app);
  app.enableShutdownHooks();

  const port = app.get<ConfigService<Env, true>>(ConfigService).get('PORT', { infer: true });
  await app.listen({ port, host: '0.0.0.0' });
  logger.log(`API em http://localhost:${port}/${API_PREFIX} — docs em /${DOCS_PATH}`, 'Bootstrap');
}

bootstrap().catch((error: unknown) => {
  const details =
    error instanceof InvalidEnvironmentError
      ? error.message
      : error instanceof Error
        ? (error.stack ?? error.message)
        : String(error);
  process.stderr.write(`Falha ao iniciar a API.\n${details}\n`);
  process.exit(1);
});
