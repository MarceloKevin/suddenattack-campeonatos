import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AppException } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_MS } from './auth.constants';
import { AuthService } from './auth.service';
import { hashRefreshToken } from './refresh-token';

const NOW = new Date('2026-10-31T22:00:00.000Z');
const REFRESH_SECRET = 'refresh-secret-for-tests-0123456789abcdef';
const ACCESS_SECRET = 'access-secret-for-tests-0123456789abcdef';
const CONTEXT = { userAgent: 'jest', ip: '127.0.0.1' };

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  name: 'Marcelo Kevin',
  nickname: 'KEVUZIN',
  knownAs: null,
  accountId: null,
  customUrl: null,
  description: null,
  email: 'kevin@test.local',
  passwordHash: 'argon-hash',
  avatarUrl: null,
  bannerUrl: null,
  socialLinks: null,
  inGameRole: null,
  userType: 'player',
  accountActive: true,
  status: 'offline',
  createdAt: NOW,
  updatedAt: NOW,
  teamMemberships: [],
  ...overrides,
});

const sessionRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'session-old',
  userId: 'user-1',
  revokedAt: null,
  expiresAt: new Date(NOW.getTime() + 1000),
  user: { accountActive: true },
  ...overrides,
});

async function expectAppError(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppException);
  expect((error as AppException).code).toBe(code);
}

describe('AuthService', () => {
  const prisma = {
    user: { findUnique: jest.fn(), create: jest.fn() },
    session: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const passwords = {
    hash: jest.fn(),
    verify: jest.fn(),
    verifyAgainstDummy: jest.fn(),
  };
  const jwt = new JwtService({
    secret: ACCESS_SECRET,
    signOptions: { expiresIn: ACCESS_TOKEN_TTL_SECONDS },
  });
  const service = new AuthService(
    prisma as unknown as PrismaService,
    jwt,
    passwords,
    { now: () => new Date(NOW) },
    { get: () => REFRESH_SECRET } as unknown as ConfigService<Env, true>,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    let sessionSeq = 0;
    prisma.session.create.mockImplementation(() =>
      Promise.resolve({ id: `session-${++sessionSeq}` }),
    );
    prisma.session.updateMany.mockResolvedValue({ count: 1 });
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    passwords.hash.mockResolvedValue('argon-hash');
    passwords.verify.mockResolvedValue(true);
    passwords.verifyAgainstDummy.mockResolvedValue(false);
  });

  const createdSession = (call = 0) =>
    (prisma.session.create.mock.calls[call] as [{ data: Record<string, unknown> }])[0].data;

  describe('register', () => {
    const dto = {
      name: 'Gabriel Santos',
      nickname: 'VIPER_BR',
      email: 'viper@test.local',
      password: 'senha123',
      knownAs: 'o sniper da Dragon Road',
      accountId: '123456789',
    };

    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve(userRow({ ...data, id: 'user-new' })),
      );
    });

    it('cria o usuário com a senha em hash e inicia a sessão', async () => {
      const result = await service.register(dto, CONTEXT);

      expect(passwords.hash).toHaveBeenCalledWith('senha123');
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            name: 'Gabriel Santos',
            nickname: 'VIPER_BR',
            email: 'viper@test.local',
            passwordHash: 'argon-hash',
            knownAs: 'o sniper da Dragon Road',
            accountId: '123456789',
          },
        }),
      );
      expect(result.user).toMatchObject({ id: 'user-new', nickname: 'VIPER_BR', team: null });
      expect(result.expiresIn).toBe(ACCESS_TOKEN_TTL_SECONDS);
      await expect(jwt.verifyAsync(result.accessToken)).resolves.toMatchObject({
        sub: 'user-new',
        sid: 'session-1',
      });
    });

    it('guarda só o hash do refresh token, com validade de 30 dias', async () => {
      const result = await service.register(dto, CONTEXT);

      const data = createdSession();
      expect(data.refreshTokenHash).toBe(hashRefreshToken(result.refreshToken, REFRESH_SECRET));
      expect(data.refreshTokenHash).not.toBe(result.refreshToken);
      expect(data).toMatchObject({ userId: 'user-new', userAgent: 'jest', ip: '127.0.0.1' });
      expect(result.refreshExpiresAt).toEqual(new Date(NOW.getTime() + REFRESH_TOKEN_TTL_MS));
    });

    it('recusa e-mail já cadastrado', async () => {
      prisma.user.findUnique.mockImplementation(({ where }: { where: { email?: string } }) =>
        Promise.resolve(where.email ? { id: 'other' } : null),
      );

      await expectAppError(service.register(dto, CONTEXT), 'USER_EMAIL_TAKEN');
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('recusa nickname já cadastrado', async () => {
      prisma.user.findUnique.mockImplementation(({ where }: { where: { nickname?: string } }) =>
        Promise.resolve(where.nickname ? { id: 'other' } : null),
      );

      await expectAppError(service.register(dto, CONTEXT), 'USER_NICKNAME_TAKEN');
    });

    it('identifica o campo em conflito quando dois cadastros chegam juntos', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'other' });
      prisma.user.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      await expectAppError(service.register(dto, CONTEXT), 'USER_NICKNAME_TAKEN');
    });
  });

  describe('login', () => {
    const dto = { email: 'kevin@test.local', password: 'senha123' };

    it('retorna tokens e o usuário com o time atual', async () => {
      prisma.user.findUnique.mockResolvedValue(
        userRow({
          status: 'in_game',
          userType: 'admin_full',
          socialLinks: { instagram: 'kevuzin', invalido: 1 },
          teamMemberships: [
            {
              role: 'CAPITAO',
              rosterSlot: 'LINEUP',
              team: {
                id: 'team-1',
                name: 'teamfrost',
                tag: 'FROST',
                logoUrl: null,
                captainId: 'user-1',
              },
            },
          ],
        }),
      );

      const result = await service.login(dto, CONTEXT);

      expect(passwords.verify).toHaveBeenCalledWith('argon-hash', 'senha123');
      expect(result.user).toMatchObject({
        status: 'in-game',
        isAdmin: true,
        socialLinks: null,
        createdAt: NOW.toISOString(),
        team: { id: 'team-1', role: 'CAPITAO', rosterSlot: 'LINEUP', isCaptain: true },
      });
      expect(prisma.session.create).toHaveBeenCalledTimes(1);
    });

    it('e-mail inexistente: mesma resposta de senha errada e verificação de tempo constante', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expectAppError(service.login(dto, CONTEXT), 'AUTH_INVALID_CREDENTIALS');
      expect(passwords.verifyAgainstDummy).toHaveBeenCalledWith('senha123');
    });

    it('senha errada', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      passwords.verify.mockResolvedValue(false);

      await expectAppError(service.login(dto, CONTEXT), 'AUTH_INVALID_CREDENTIALS');
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('bloqueia conta desativada com mensagem própria', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow({ accountActive: false }));

      await expectAppError(service.login(dto, CONTEXT), 'AUTH_ACCOUNT_DISABLED');
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('não revela que a conta está desativada para quem erra a senha', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow({ accountActive: false }));
      passwords.verify.mockResolvedValue(false);

      await expectAppError(service.login(dto, CONTEXT), 'AUTH_INVALID_CREDENTIALS');
    });
  });

  describe('refresh', () => {
    const token = 'refresh-token-atual';

    it('rotaciona: revoga a sessão atual e cria outra', async () => {
      prisma.session.findUnique.mockResolvedValue(sessionRow());

      const result = await service.refresh(token, CONTEXT);

      expect(prisma.session.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { refreshTokenHash: hashRefreshToken(token, REFRESH_SECRET) },
        }),
      );
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { id: 'session-old', revokedAt: null },
        data: { revokedAt: NOW, lastUsedAt: NOW },
      });
      expect(result.refreshToken).not.toBe(token);
      expect(createdSession().refreshTokenHash).toBe(
        hashRefreshToken(result.refreshToken, REFRESH_SECRET),
      );
      await expect(jwt.verifyAsync(result.accessToken)).resolves.toMatchObject({
        sub: 'user-1',
        sid: 'session-1',
      });
    });

    it('sem cookie', async () => {
      await expectAppError(service.refresh(undefined, CONTEXT), 'AUTH_REFRESH_INVALID');
    });

    it('token desconhecido', async () => {
      prisma.session.findUnique.mockResolvedValue(null);

      await expectAppError(service.refresh(token, CONTEXT), 'AUTH_REFRESH_INVALID');
    });

    it('token expirado é revogado', async () => {
      prisma.session.findUnique.mockResolvedValue(sessionRow({ expiresAt: NOW }));

      await expectAppError(service.refresh(token, CONTEXT), 'AUTH_REFRESH_INVALID');
      expect(prisma.session.update).toHaveBeenCalledWith({
        where: { id: 'session-old' },
        data: { revokedAt: NOW },
      });
    });

    it('reuso de token já rotacionado revoga todas as sessões do usuário', async () => {
      prisma.session.findUnique.mockResolvedValue(sessionRow({ revokedAt: new Date(0) }));

      await expectAppError(service.refresh(token, CONTEXT), 'AUTH_REFRESH_REUSED');
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: NOW },
      });
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('rotação concorrente do mesmo token também é tratada como reuso', async () => {
      prisma.session.findUnique.mockResolvedValue(sessionRow());
      prisma.session.updateMany.mockResolvedValueOnce({ count: 0 });

      await expectAppError(service.refresh(token, CONTEXT), 'AUTH_REFRESH_REUSED');
      expect(prisma.session.updateMany).toHaveBeenLastCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: NOW },
      });
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('conta desativada encerra as sessões', async () => {
      prisma.session.findUnique.mockResolvedValue(sessionRow({ user: { accountActive: false } }));

      await expectAppError(service.refresh(token, CONTEXT), 'AUTH_ACCOUNT_DISABLED');
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: NOW },
      });
    });
  });

  describe('logout', () => {
    it('revoga a sessão do refresh token', async () => {
      await service.logout('token-x');

      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { refreshTokenHash: hashRefreshToken('token-x', REFRESH_SECRET), revokedAt: null },
        data: { revokedAt: NOW },
      });
    });

    it('sem cookie não faz nada', async () => {
      await service.logout(undefined);

      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('logout-all revoga todas as sessões ativas', async () => {
      await service.logoutAll('user-1');

      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: NOW },
      });
    });
  });

  describe('changePassword', () => {
    const current = {
      id: 'user-1',
      sessionId: 'session-atual',
      nickname: 'K',
      userType: 'player' as const,
    };

    beforeEach(() => {
      (prisma.user as Record<string, jest.Mock>).findUniqueOrThrow = jest
        .fn()
        .mockResolvedValue({ passwordHash: 'argon-hash' });
      (prisma.user as Record<string, jest.Mock>).update = jest.fn();
      passwords.verify.mockImplementation((_hash: string, password: string) =>
        Promise.resolve(password === 'senha-atual'),
      );
      passwords.hash.mockResolvedValue('novo-hash');
    });

    it('troca a senha e encerra as outras sessões, mantendo a atual', async () => {
      await service.changePassword(current, 'senha-atual', 'senha-nova');

      expect((prisma.user as Record<string, jest.Mock>).update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { passwordHash: 'novo-hash' },
      });
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null, id: { not: 'session-atual' } },
        data: { revokedAt: NOW },
      });
    });

    it('senha atual incorreta', async () => {
      await expectAppError(
        service.changePassword(current, 'errada', 'senha-nova'),
        'USER_CURRENT_PASSWORD_INVALID',
      );
      expect(passwords.hash).not.toHaveBeenCalled();
    });

    it('nova senha igual à atual', async () => {
      await expectAppError(
        service.changePassword(current, 'senha-atual', 'senha-atual'),
        'USER_PASSWORD_UNCHANGED',
      );
    });
  });

  describe('authenticate', () => {
    const activeSession = (overrides: Record<string, unknown> = {}) => ({
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(NOW.getTime() + 60_000),
      user: { id: 'user-1', nickname: 'KEVUZIN', userType: 'admin', accountActive: true },
      ...overrides,
    });
    const sign = (payload: object, expiresIn = 900) => jwt.signAsync(payload, { expiresIn });

    it('aceita token válido com sessão ativa', async () => {
      prisma.session.findUnique.mockResolvedValue(activeSession());

      await expect(
        service.authenticate(await sign({ sub: 'user-1', sid: 'session-1' })),
      ).resolves.toEqual({
        id: 'user-1',
        sessionId: 'session-1',
        nickname: 'KEVUZIN',
        userType: 'admin',
      });
    });

    it('token expirado tem código próprio', async () => {
      await expectAppError(
        service.authenticate(await sign({ sub: 'user-1', sid: 'session-1' }, -10)),
        'AUTH_TOKEN_EXPIRED',
      );
    });

    it.each([
      ['assinatura inválida', () => Promise.resolve('a.b.c')],
      ['payload sem sid', () => sign({ sub: 'user-1' })],
    ])('recusa %s', async (_label, makeToken) => {
      await expectAppError(service.authenticate(await makeToken()), 'AUTH_UNAUTHENTICATED');
    });

    it.each([
      ['sessão inexistente', null],
      ['sessão revogada (logout)', activeSession({ revokedAt: NOW })],
      ['sessão expirada', activeSession({ expiresAt: NOW })],
      ['sessão de outro usuário', activeSession({ userId: 'user-2' })],
    ])('recusa %s', async (_label, session) => {
      prisma.session.findUnique.mockResolvedValue(session);

      await expectAppError(
        service.authenticate(await sign({ sub: 'user-1', sid: 'session-1' })),
        'AUTH_UNAUTHENTICATED',
      );
    });

    it('conta desativada deixa de acessar na hora', async () => {
      prisma.session.findUnique.mockResolvedValue(
        activeSession({
          user: { id: 'user-1', nickname: 'K', userType: 'player', accountActive: false },
        }),
      );

      await expectAppError(
        service.authenticate(await sign({ sub: 'user-1', sid: 'session-1' })),
        'AUTH_ACCOUNT_DISABLED',
      );
    });
  });
});
