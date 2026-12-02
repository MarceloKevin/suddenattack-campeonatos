import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule, type Params } from 'nestjs-pino';
import type { Env } from '../../config/env';
import { API_PREFIX } from '../http/api-prefix';
import { resolveRequestId } from './request-id';

const HEALTH_PATH = `/${API_PREFIX}/health`;

@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): Params => {
        const isDev = config.get('NODE_ENV', { infer: true }) === 'development';
        return {
          pinoHttp: {
            level: config.get('LOG_LEVEL', { infer: true }),
            // O Fastify já resolveu o id (ver createFastifyAdapter); reaproveitamos para logs e header baterem.
            genReqId: (req) => (typeof req.id === 'string' ? req.id : resolveRequestId(req)),
            customLogLevel: (_req, res, err) => {
              if (err || res.statusCode >= 500) return 'error';
              if (res.statusCode >= 400) return 'warn';
              return 'info';
            },
            autoLogging: {
              // O middie (middlewares no Fastify) reescreve req.url; a URL completa fica em originalUrl.
              ignore: (req) => {
                const url = (req as typeof req & { originalUrl?: string }).originalUrl ?? req.url;
                return url?.startsWith(HEALTH_PATH) ?? false;
              },
            },
            serializers: {
              req: (req: { id: unknown; method: string; url: string }) => ({
                id: req.id,
                method: req.method,
                url: req.url,
              }),
              res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
            },
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'res.headers["set-cookie"]',
                '*.password',
                '*.passwordHash',
                '*.accessToken',
                '*.refreshToken',
              ],
              censor: '[REDACTED]',
            },
            transport: isDev
              ? {
                  target: 'pino-pretty',
                  options: {
                    singleLine: true,
                    translateTime: 'SYS:HH:MM:ss.l',
                    ignore: 'pid,hostname',
                  },
                }
              : undefined,
          },
        };
      },
    }),
  ],
})
export class LoggingModule {}
