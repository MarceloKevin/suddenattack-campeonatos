import { validateEnv } from './env';

const validEnv = {
  PORT: '3000',
  FRONTEND_URL: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db?schema=public',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  S3_ENDPOINT: 'http://localhost:9000',
  S3_BUCKET: 'suddenattack',
  S3_ACCESS_KEY: 'key',
  S3_SECRET_KEY: 'secret',
  S3_PUBLIC_URL: 'http://localhost:9000/suddenattack',
};

describe('validateEnv', () => {
  it('aceita um ambiente completo e aplica defaults e coerção', () => {
    const env = validateEnv({ ...validEnv, UNRELATED_VAR: 'x' });

    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env).not.toHaveProperty('UNRELATED_VAR');
    expect(env.S3_REGION).toBe('us-east-1');
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
  });

  it('S3_FORCE_PATH_STYLE aceita só true/false', () => {
    expect(validateEnv({ ...validEnv, S3_FORCE_PATH_STYLE: 'false' }).S3_FORCE_PATH_STYLE).toBe(
      false,
    );
    expect(() => validateEnv({ ...validEnv, S3_FORCE_PATH_STYLE: 'sim' })).toThrow(
      /S3_FORCE_PATH_STYLE/,
    );
  });

  it.each(Object.keys(validEnv))('falha quando %s está ausente', (key) => {
    const env: Record<string, unknown> = { ...validEnv };
    delete env[key];

    expect(() => validateEnv(env)).toThrow(new RegExp(`- ${key}:`));
  });

  it('rejeita DATABASE_URL que não é PostgreSQL', () => {
    expect(() => validateEnv({ ...validEnv, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejeita segredos JWT curtos', () => {
    expect(() => validateEnv({ ...validEnv, JWT_ACCESS_SECRET: 'curto' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('rejeita segredos JWT iguais', () => {
    expect(() =>
      validateEnv({ ...validEnv, JWT_REFRESH_SECRET: validEnv.JWT_ACCESS_SECRET }),
    ).toThrow('JWT_ACCESS_SECRET e JWT_REFRESH_SECRET precisam ser diferentes.');
  });
});
