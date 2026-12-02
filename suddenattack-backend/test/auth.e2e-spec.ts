import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { LOGIN_THROTTLE, REFRESH_COOKIE_NAME } from '../src/modules/auth/auth.constants';
import { createTestApp } from './utils/create-test-app';

type InjectResponse = Awaited<ReturnType<NestFastifyApplication['inject']>>;

interface AuthBody {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: { id: string; nickname: string; email: string; team: unknown };
}

describe('Auth (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const run = randomUUID().slice(0, 6);
  let seq = 0;

  const newAccount = () => {
    seq += 1;
    return {
      name: 'Jogador E2E',
      nickname: `e2e_${run}_${seq}`,
      email: `E2E_${run}_${seq}@Test.Local`,
      password: 'senha123',
      knownAs: 'o sniper da Dragon Road',
      accountId: '123456789',
    };
  };

  const clearThrottle = async () => {
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
  };

  const refreshCookieOf = (res: InjectResponse) =>
    res.cookies.find((c) => c.name === REFRESH_COOKIE_NAME);

  const post = (url: string, options: { body?: object; cookie?: string; token?: string } = {}) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/auth/${url}`,
      payload: options.body,
      cookies: options.cookie ? { [REFRESH_COOKIE_NAME]: options.cookie } : undefined,
      headers: options.token ? { authorization: `Bearer ${options.token}` } : undefined,
    });

  const me = (token: string) =>
    app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });

  const register = async () => {
    const account = newAccount();
    const res = await post('register', { body: account });
    expect(res.statusCode).toBe(201);
    return { account, res, body: res.json<AuthBody>(), cookie: refreshCookieOf(res)!.value };
  };

  const login = async (email: string, password = 'senha123') => {
    const res = await post('login', { body: { email, password } });
    return { res, body: res.json<AuthBody>(), cookie: refreshCookieOf(res)?.value };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS_CLIENT);
  });

  beforeEach(clearThrottle);

  afterAll(async () => {
    await clearThrottle();
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `e2e_${run}_` } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.team.deleteMany({ where: { captainId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('fluxo completo: register → login → me → refresh → logout', async () => {
    // register
    const { account, res: registerRes, body: registered } = await register();
    expect(registered).toMatchObject({
      tokenType: 'Bearer',
      expiresIn: 900,
      user: {
        nickname: account.nickname.toUpperCase(),
        email: account.email.toLowerCase(),
        userType: 'player',
        isAdmin: false,
        team: null,
      },
    });
    const cookie = refreshCookieOf(registerRes)!;
    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/api/v1/auth',
    });
    const days = (new Date(cookie.expires!).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);

    const stored = await prisma.session.findMany({ where: { userId: registered.user.id } });
    expect(stored).toHaveLength(1);
    expect(stored[0]!.refreshTokenHash).not.toBe(cookie.value);
    expect(stored[0]!.userAgent).toBe('lightMyRequest');

    // login (e-mail com outra capitalização)
    const logged = await login(account.email.toUpperCase());
    expect(logged.res.statusCode).toBe(200);
    expect(logged.body.user.id).toBe(registered.user.id);

    // me
    const meRes = await me(logged.body.accessToken);
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json()).toMatchObject({
      id: registered.user.id,
      knownAs: 'o sniper da Dragon Road',
      accountId: '123456789',
      status: 'offline',
    });

    // refresh: novo access token e novo refresh token
    const refreshRes = await post('refresh', { cookie: logged.cookie });
    expect(refreshRes.statusCode).toBe(200);
    const refreshed = refreshRes.json<{ accessToken: string; tokenType: string }>();
    const rotated = refreshCookieOf(refreshRes)!.value;
    expect(rotated).not.toBe(logged.cookie);
    expect((await me(refreshed.accessToken)).statusCode).toBe(200);
    // O access token da sessão rotacionada deixa de valer.
    expect((await me(logged.body.accessToken)).statusCode).toBe(401);

    // logout: sessão encerrada e cookie removido
    const logoutRes = await post('logout', { cookie: rotated });
    expect(logoutRes.statusCode).toBe(204);
    const cleared = refreshCookieOf(logoutRes)!;
    expect(cleared.value).toBe('');
    expect(new Date(cleared.expires!).getTime()).toBeLessThan(Date.now());
    expect((await me(refreshed.accessToken)).json()).toMatchObject({
      code: 'AUTH_UNAUTHENTICATED',
    });
    expect((await post('logout', { cookie: rotated })).statusCode).toBe(204);
  });

  it('reuso de refresh token antigo encerra todas as sessões do usuário', async () => {
    const { account } = await register();
    const deviceA = await login(account.email);
    const deviceB = await login(account.email);

    const rotatedA = await post('refresh', { cookie: deviceA.cookie });
    expect(rotatedA.statusCode).toBe(200);

    // Atacante reapresenta o token antigo do dispositivo A.
    const replay = await post('refresh', { cookie: deviceA.cookie });
    expect(replay.statusCode).toBe(401);
    expect(replay.json()).toMatchObject({ code: 'AUTH_REFRESH_REUSED' });
    expect(refreshCookieOf(replay)?.value).toBe('');

    expect((await me(deviceB.body.accessToken)).statusCode).toBe(401);
    expect((await post('refresh', { cookie: deviceB.cookie })).statusCode).toBe(401);
    expect((await post('refresh', { cookie: refreshCookieOf(rotatedA)!.value })).statusCode).toBe(
      401,
    );
    const active = await prisma.session.count({
      where: { user: { email: account.email.toLowerCase() }, revokedAt: null },
    });
    expect(active).toBe(0);
  });

  it('refresh sem cookie ou com token desconhecido', async () => {
    expect((await post('refresh')).json()).toMatchObject({ code: 'AUTH_REFRESH_INVALID' });
    expect((await post('refresh', { cookie: 'nao-existe' })).json()).toMatchObject({
      code: 'AUTH_REFRESH_INVALID',
    });
  });

  it('logout-all encerra todas as sessões', async () => {
    const { account, body } = await register();
    const other = await login(account.email);

    const res = await post('logout-all', { token: body.accessToken });
    expect(res.statusCode).toBe(204);
    expect((await me(other.body.accessToken)).statusCode).toBe(401);
    expect((await post('logout-all')).statusCode).toBe(401);
  });

  it('conta desativada não entra e perde o acesso na hora', async () => {
    const { account, body } = await register();
    await prisma.user.update({
      where: { id: body.user.id },
      data: { accountActive: false },
    });

    const res = await login(account.email);
    expect(res.res.statusCode).toBe(403);
    expect(res.res.json()).toEqual({
      statusCode: 403,
      code: 'AUTH_ACCOUNT_DISABLED',
      message: 'Sua conta está desativada. Fale com a staff.',
    });
    expect((await me(body.accessToken)).json()).toMatchObject({ code: 'AUTH_ACCOUNT_DISABLED' });
  });

  it('credenciais inválidas não revelam se o e-mail existe', async () => {
    const { account } = await register();

    const wrongPassword = await login(account.email, 'senha-errada');
    const unknownEmail = await login(`ninguem_${run}@test.local`);
    expect(wrongPassword.res.statusCode).toBe(401);
    expect(wrongPassword.res.json()).toEqual(unknownEmail.res.json());
    expect(wrongPassword.res.json()).toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
  });

  it('cadastro recusa e-mail e nickname repetidos (sem diferenciar maiúsculas)', async () => {
    const { account } = await register();

    const sameEmail = await post('register', {
      body: { ...newAccount(), email: account.email.toUpperCase() },
    });
    expect(sameEmail.statusCode).toBe(409);
    expect(sameEmail.json()).toMatchObject({ code: 'USER_EMAIL_TAKEN' });

    const sameNickname = await post('register', {
      body: { ...newAccount(), nickname: account.nickname.toLowerCase() },
    });
    expect(sameNickname.json()).toMatchObject({ code: 'USER_NICKNAME_TAKEN' });
  });

  it('cadastro valida os campos com mensagens em português', async () => {
    const res = await post('register', { body: { ...newAccount(), password: '123' } });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'password: A senha deve ter no mínimo 6 caracteres.',
    });
  });

  it('me traz o time atual', async () => {
    const { body } = await register();
    const team = await prisma.team.create({
      data: {
        name: `Time ${run}`,
        tag: `T${run}`,
        captainId: body.user.id,
        memberships: {
          create: { userId: body.user.id, role: 'CAPITAO', rosterSlot: 'LINEUP' },
        },
      },
    });

    expect((await me(body.accessToken)).json()).toMatchObject({
      team: {
        id: team.id,
        tag: `T${run}`,
        role: 'CAPITAO',
        rosterSlot: 'LINEUP',
        isCaptain: true,
      },
    });
  });

  it('me exige login', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'AUTH_UNAUTHENTICATED' });
  });

  it(`login é limitado a ${LOGIN_THROTTLE.limit} tentativas por minuto por IP`, async () => {
    const attempts = [];
    for (let i = 0; i <= LOGIN_THROTTLE.limit; i += 1) {
      attempts.push(await login(`ninguem_${run}@test.local`));
    }

    expect(attempts.slice(0, -1).every((a) => a.res.statusCode === 401)).toBe(true);
    const blocked = attempts.at(-1)!.res;
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });
});
