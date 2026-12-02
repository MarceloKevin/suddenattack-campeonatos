import type { AuthUser } from '../../common/auth/auth-user';

/** Prisma falso com os métodos usados pelo TournamentsService. */
export function createPrismaMock() {
  const prisma = {
    tournament: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    tournamentPrizeTier: { deleteMany: jest.fn(), createMany: jest.fn() },
    tournamentRuleTopic: { deleteMany: jest.fn(), createMany: jest.fn() },
    tournamentMap: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    tournamentTeamEntry: { count: jest.fn(), groupBy: jest.fn() },
    tournamentPlayerEntry: { count: jest.fn(), groupBy: jest.fn() },
    match: { count: jest.fn() },
    gameMap: { findMany: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  resetPrismaMock(prisma);
  return prisma;
}

/** Zera retornos entre testes; contagens começam em 0 e a transação é de passagem. */
export function resetPrismaMock(prisma: PrismaMock): void {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  for (const model of [prisma.tournamentTeamEntry, prisma.tournamentPlayerEntry, prisma.match]) {
    model.count.mockResolvedValue(0);
  }
  prisma.tournamentTeamEntry.groupBy.mockResolvedValue([]);
  prisma.tournamentPlayerEntry.groupBy.mockResolvedValue([]);
}

export type PrismaMock = ReturnType<typeof createPrismaMock>;

export const NOW = new Date('2026-10-31T22:00:00.000Z');

export const admin: AuthUser = {
  id: 'admin-1',
  sessionId: 's',
  nickname: 'ADM',
  userType: 'admin',
};
export const player: AuthUser = { id: 'p1', sessionId: 's', nickname: 'P1', userType: 'player' };

/** Linha do torneio no formato de tournamentDetailInclude (superconjunto da linha simples). */
export const tournamentRow = (overrides: Record<string, unknown> = {}) => ({
  id: 't1',
  name: 'Copa Sudden',
  tag: 'COPA',
  description: null,
  bannerUrl: null,
  status: 'open',
  structure: 'single_elim',
  groupFormat: 'MD1',
  knockoutFormat: 'MD3',
  finalFormat: 'MD5',
  winnersFinalFormat: null,
  losersFinalFormat: null,
  groupCount: null,
  qualifyPerGroup: null,
  startDate: new Date('2026-11-05T03:00:00.000Z'),
  endDate: new Date('2026-11-07T02:59:59.999Z'),
  prizePool: null,
  maxTeams: 16,
  maxPlayers: null,
  server: null,
  championEntryId: null,
  createdById: 'admin-1',
  createdAt: NOW,
  updatedAt: NOW,
  championEntry: null,
  prizeTiers: [],
  ruleTopics: [],
  maps: [],
  entries: [],
  playerEntries: [],
  groups: [],
  matches: [],
  ...overrides,
});

export const auditedActions = (prisma: PrismaMock): string[] =>
  (prisma.auditLog.create.mock.calls as [{ data: { action: string } }][]).map(
    ([arg]) => arg.data.action,
  );
