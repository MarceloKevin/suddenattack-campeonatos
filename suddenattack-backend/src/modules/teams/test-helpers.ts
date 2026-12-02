import type { AuthUser } from '../../common/auth/auth-user';
import { AppException } from '../../common/errors/app.exception';

/** Prisma falso com os métodos usados pelos services de times. */
export function createPrismaMock() {
  const prisma = {
    team: {
      findFirst: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    teamMembership: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    teamInvite: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    teamJoinRequest: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    tournamentTeamEntry: { findMany: jest.fn(), deleteMany: jest.fn() },
    user: { findUnique: jest.fn() },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  resetPrismaMock(prisma);
  return prisma;
}

/** Zera retornos e implementações entre testes, mantendo a transação de passagem. */
export function resetPrismaMock(prisma: { $transaction: jest.Mock }): void {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
}

export type PrismaMock = ReturnType<typeof createPrismaMock>;

export const NOW = new Date('2026-10-31T22:00:00.000Z');

export const actor = (id = 'captain', userType: AuthUser['userType'] = 'player'): AuthUser => ({
  id,
  sessionId: 's',
  nickname: id.toUpperCase(),
  userType,
});

export const activeTeam = (overrides: Record<string, unknown> = {}) => ({
  id: 'team-1',
  name: 'teamfrost',
  captainId: 'captain',
  maxMembers: 10,
  ...overrides,
});

export async function expectAppError(
  promise: Promise<unknown>,
  code: string,
  message?: string,
): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppException);
  expect((error as AppException).code).toBe(code);
  if (message) expect((error as AppException).message).toBe(message);
}

/** Ações gravadas no AuditLog, na ordem. */
export const auditedActions = (prisma: PrismaMock): string[] =>
  (prisma.auditLog.create.mock.calls as [{ data: { action: string } }][]).map(
    ([arg]) => arg.data.action,
  );
