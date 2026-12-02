import './zod-locale';
import { z } from 'zod';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const secret = z.string().min(32);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    FRONTEND_URL: z.url({ protocol: /^https?$/ }),

    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),

    JWT_ACCESS_SECRET: secret,
    JWT_REFRESH_SECRET: secret,

    S3_ENDPOINT: z.url({ protocol: /^https?$/ }),
    S3_BUCKET: z.string().min(3),
    S3_ACCESS_KEY: z.string().min(1),
    S3_SECRET_KEY: z.string().min(1),
    S3_PUBLIC_URL: z.url({ protocol: /^https?$/ }),
    /** MinIO aceita qualquer região; no Cloudflare R2 use "auto". */
    S3_REGION: z.string().min(1).default('us-east-1'),
    /** URL no formato <endpoint>/<bucket>/<key> (MinIO e R2). */
    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
  })
  .refine((env) => env.JWT_ACCESS_SECRET !== env.JWT_REFRESH_SECRET, {
    message: 'JWT_ACCESS_SECRET e JWT_REFRESH_SECRET precisam ser diferentes.',
    path: ['JWT_REFRESH_SECRET'],
  });

export type Env = z.infer<typeof envSchema>;

export class InvalidEnvironmentError extends Error {
  override readonly name = 'InvalidEnvironmentError';
}

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.') || '(raiz)'}: ${issue.message}`,
    );
    throw new InvalidEnvironmentError(`Variáveis de ambiente inválidas:\n${lines.join('\n')}`);
  }
  return result.data;
}
