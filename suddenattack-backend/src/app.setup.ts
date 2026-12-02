import fastifyCookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { ConfigService } from '@nestjs/config';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { IncomingMessage } from 'node:http';
import { API_PREFIX } from './common/http/api-prefix';
import { setupSwagger } from './common/http/swagger';
import { REQUEST_ID_HEADER, resolveRequestId } from './common/logging/request-id';
import type { Env } from './config/env';

export function createFastifyAdapter(): FastifyAdapter {
  return new FastifyAdapter({
    // Em produção a API fica atrás do Nginx: sem isso request.ip seria o IP do proxy
    // e o rate limit do login (ThrottlerGuard) valeria para todos os usuários juntos.
    trustProxy: true,
    requestIdHeader: false,
    genReqId: (req: IncomingMessage) => {
      const id = resolveRequestId(req);
      // Exposto no request cru para o pino-http (nestjs-pino) usar o mesmo id.
      req.id = id;
      return id;
    },
  });
}

/** Configuração compartilhada entre main.ts e os testes e2e. Chamar antes de `init`/`listen`. */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.setGlobalPrefix(API_PREFIX);

  app.enableCors({
    origin: new URL(config.get('FRONTEND_URL', { infer: true })).origin,
    credentials: true,
  });

  await app.register(helmet, {
    // Liberações mínimas para o Swagger UI em /api/docs.
    contentSecurityPolicy: {
      directives: {
        defaultSrc: [`'self'`],
        styleSrc: [`'self'`, `'unsafe-inline'`],
        imgSrc: [`'self'`, 'data:', 'validator.swagger.io'],
        scriptSrc: [`'self'`, `'unsafe-inline'`],
      },
    },
  });
  await app.register(fastifyCookie);

  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', (request, reply, done) => {
      void reply.header(REQUEST_ID_HEADER, request.id);
      done();
    });

  setupSwagger(app);
}
