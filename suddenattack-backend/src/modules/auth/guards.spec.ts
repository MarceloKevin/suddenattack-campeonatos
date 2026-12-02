import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../../common/auth/auth-user';
import { IS_PUBLIC_KEY, MIN_USER_TYPE_KEY } from '../../common/auth/decorators';
import { RolesGuard } from '../../common/auth/roles.guard';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import type { UserType } from '../../generated/prisma/client';
import type { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

const user = (userType: UserType): AuthUser => ({
  id: 'user-1',
  sessionId: 'session-1',
  nickname: 'KEVUZIN',
  userType,
});

function contextWith(
  metadata: Record<string, unknown>,
  request: { headers?: Record<string, string>; user?: AuthUser },
) {
  const handler = () => undefined;
  const reflector = new Reflector();
  jest
    .spyOn(reflector, 'getAllAndOverride')
    .mockImplementation((key: unknown) => metadata[key as string]);
  const req = { headers: {}, ...request };
  const context = {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => Object,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { reflector, context, req };
}

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof AppException ? error.code : 'OUTRO_ERRO';
  }
  return undefined;
};

describe('RolesGuard', () => {
  it('libera rotas sem @MinUserType', () => {
    const { reflector, context } = contextWith({}, {});
    expect(new RolesGuard(reflector).canActivate(context)).toBe(true);
  });

  it('exige login quando há @MinUserType', () => {
    const { reflector, context } = contextWith({ [MIN_USER_TYPE_KEY]: 'admin' }, {});
    expect(codeOf(() => new RolesGuard(reflector).canActivate(context))).toBe(
      'AUTH_UNAUTHENTICATED',
    );
  });

  it.each([
    ['admin_master', true],
    ['admin_full', true],
    ['admin', true],
    ['streamer', false],
    ['player', false],
  ] as [UserType, boolean][])('@MinUserType("admin") com %s: libera=%s', (type, allowed) => {
    const { reflector, context } = contextWith(
      { [MIN_USER_TYPE_KEY]: 'admin' },
      { user: user(type) },
    );
    const guard = new RolesGuard(reflector);

    if (allowed) expect(guard.canActivate(context)).toBe(true);
    else expect(codeOf(() => guard.canActivate(context))).toBe('FORBIDDEN');
  });
});

describe('JwtAuthGuard', () => {
  const authenticate = jest.fn();
  const auth = { authenticate } as unknown as AuthService;

  beforeEach(() => authenticate.mockReset());

  it('rota privada sem token: 401', async () => {
    const { reflector, context } = contextWith({}, {});

    await expect(new JwtAuthGuard(reflector, auth).canActivate(context)).rejects.toMatchObject({
      code: 'AUTH_UNAUTHENTICATED',
    });
  });

  it('rota pública sem token: libera', async () => {
    const { reflector, context } = contextWith({ [IS_PUBLIC_KEY]: true }, {});

    await expect(new JwtAuthGuard(reflector, auth).canActivate(context)).resolves.toBe(true);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('anexa o usuário quando o token é válido', async () => {
    authenticate.mockResolvedValue(user('player'));
    const { reflector, context, req } = contextWith(
      {},
      { headers: { authorization: 'Bearer abc' } },
    );

    await expect(new JwtAuthGuard(reflector, auth).canActivate(context)).resolves.toBe(true);
    expect(authenticate).toHaveBeenCalledWith('abc');
    expect(req.user).toEqual(user('player'));
  });

  it('rota privada com token inválido repassa o erro', async () => {
    authenticate.mockRejectedValue(new AppException(Errors.AUTH_TOKEN_EXPIRED));
    const { reflector, context } = contextWith({}, { headers: { authorization: 'Bearer abc' } });

    await expect(new JwtAuthGuard(reflector, auth).canActivate(context)).rejects.toMatchObject({
      code: 'AUTH_TOKEN_EXPIRED',
    });
  });

  it('rota pública com token inválido segue como visitante', async () => {
    authenticate.mockRejectedValue(new AppException(Errors.AUTH_TOKEN_EXPIRED));
    const { reflector, context, req } = contextWith(
      { [IS_PUBLIC_KEY]: true },
      { headers: { authorization: 'Bearer abc' } },
    );

    await expect(new JwtAuthGuard(reflector, auth).canActivate(context)).resolves.toBe(true);
    expect(req.user).toBeUndefined();
  });

  it('ignora esquema diferente de Bearer', async () => {
    const { reflector, context } = contextWith({}, { headers: { authorization: 'Basic abc' } });

    await expect(new JwtAuthGuard(reflector, auth).canActivate(context)).rejects.toMatchObject({
      code: 'AUTH_UNAUTHENTICATED',
    });
    expect(authenticate).not.toHaveBeenCalled();
  });
});
