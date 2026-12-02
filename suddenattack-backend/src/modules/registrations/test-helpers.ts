import type { AuthUser } from '../../common/auth/auth-user';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { TournamentEngineService } from '../tournament-engine/tournament-engine.service';
import { MixEntriesService } from './mix-entries.service';
import { TeamEntriesService } from './team-entries.service';

export const NOW = new Date('2026-10-31T22:00:00.000Z');
export const SEED = '5eed'.repeat(16);

/** Prisma falso com os métodos usados pelos services de inscrição (tx = o próprio mock). */
export function createPrismaMock() {
  const prisma = {
    tournament: { findUnique: jest.fn(), update: jest.fn() },
    team: { findFirst: jest.fn() },
    teamMembership: { findFirst: jest.fn(), count: jest.fn() },
    tournamentTeamEntry: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    tournamentEntryPlayer: { findFirst: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    tournamentPlayerEntry: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    tournamentGroupTeam: { count: jest.fn() },
    tournamentGroup: { deleteMany: jest.fn() },
    match: { count: jest.fn(), deleteMany: jest.fn() },
    user: { findMany: jest.fn() },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  resetPrismaMock(prisma);
  return prisma;
}

export type PrismaMock = ReturnType<typeof createPrismaMock>;

/** Zera os mocks entre testes; contagens começam em 0 e a transação é de passagem. */
export function resetPrismaMock(prisma: PrismaMock): void {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prisma.$queryRaw.mockResolvedValue([]);
  for (const counter of [
    prisma.teamMembership.count,
    prisma.tournamentTeamEntry.count,
    prisma.tournamentPlayerEntry.count,
    prisma.tournamentGroupTeam.count,
    prisma.match.count,
  ]) {
    counter.mockResolvedValue(0);
  }
  prisma.tournamentTeamEntry.findUniqueOrThrow.mockImplementation(
    ({ where }: { where: { id: string } }) => Promise.resolve(entryRow({ id: where.id })),
  );
  prisma.user.findMany.mockResolvedValue([]);
  prisma.tournamentTeamEntry.findMany.mockResolvedValue([]);
}

export function createServices(prisma: PrismaMock) {
  const clock = { now: () => NOW };
  const random = { seed: () => SEED };
  const db = prisma as unknown as PrismaService;
  return {
    teamEntries: new TeamEntriesService(db, clock),
    mixEntries: new MixEntriesService(
      db,
      clock,
      random,
      new TournamentEngineService(db, clock, random),
    ),
  };
}

export const user = (id: string, userType: AuthUser['userType'] = 'player'): AuthUser => ({
  id,
  sessionId: 's',
  nickname: id.toUpperCase(),
  userType,
});

export const admin = user('admin-1', 'admin');
export const captain = user('cap');

export const tournamentRow = (overrides: Record<string, unknown> = {}) => ({
  id: 't1',
  status: 'open',
  structure: 'single_elim',
  maxTeams: 16,
  maxPlayers: null,
  ...overrides,
});

export const mixTournament = (overrides: Record<string, unknown> = {}) =>
  tournamentRow({ structure: 'mix_single_elim', maxTeams: 4, maxPlayers: 20, ...overrides });

/** Linha no formato de teamEntryInclude. */
export const entryRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'e1',
  tournamentId: 't1',
  teamId: 'team-1',
  seed: null,
  confirmed: false,
  registeredAt: NOW,
  isMixTeam: false,
  team: { id: 'team-1', name: 'Frost', tag: 'FRST', logoUrl: null },
  players: [],
  mixPlayers: [],
  ...overrides,
});

export const playerEntryRow = (overrides: Record<string, unknown> = {}) => ({
  tournamentId: 't1',
  userId: 'p1',
  confirmed: false,
  registeredAt: NOW,
  mixTeamEntryId: null,
  user: { id: 'p1', nickname: 'P1', name: 'Jogador 1', avatarUrl: null },
  ...overrides,
});

export const auditCalls = (prisma: PrismaMock) =>
  (
    prisma.auditLog.create.mock.calls as [
      { data: { action: string; entityId: string; metadata: Record<string, unknown> } },
    ][]
  ).map(([arg]) => arg.data);
