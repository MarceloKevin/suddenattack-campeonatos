import type { AuthUser } from '../../common/auth/auth-user';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { TournamentEngineService } from './tournament-engine.service';

export const NOW = new Date('2026-11-06T22:00:00.000Z');
export const SEED = 'ab'.repeat(32);
export const admin: AuthUser = {
  id: 'admin-1',
  sessionId: 's',
  nickname: 'ADM',
  userType: 'admin',
};

type Row = Record<string, unknown>;

export const tournamentRow = (overrides: Row = {}): Row => ({
  id: 't1',
  name: 'Copa',
  status: 'active',
  structure: 'single_elim',
  groupFormat: 'MD1',
  knockoutFormat: 'MD3',
  finalFormat: 'MD5',
  winnersFinalFormat: null,
  losersFinalFormat: null,
  groupCount: null,
  qualifyPerGroup: null,
  startDate: new Date('2026-11-05T03:00:00.000Z'),
  endDate: new Date('2026-11-20T02:59:59.999Z'),
  maxTeams: 16,
  maxPlayers: null,
  championEntryId: null,
  ...overrides,
});

const matchesWhere = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && 'in' in value) {
      return (value.in as unknown[]).includes(row[key]);
    }
    return row[key] === value;
  });

/**
 * Prisma em memória com só o que o TournamentEngineService usa: suficiente para exercitar
 * geração, resultados e encerramento sem banco. `$transaction` passa o próprio fake.
 */
export function createFakePrisma(options: { tournament?: Row; entries?: number } = {}) {
  let seq = 0;
  const id = (prefix: string) => `${prefix}${(seq += 1)}`;
  const state = {
    tournament: tournamentRow(options.tournament),
    entries: Array.from({ length: options.entries ?? 4 }, (_, i) => ({
      id: `e${i + 1}`,
      tournamentId: 't1',
      teamId: `team${i + 1}`,
      seed: null as number | null,
      confirmed: true,
      registeredAt: new Date(Date.UTC(2026, 9, 1, 0, i)),
      team: { name: `Time ${String(i + 1).padStart(2, '0')}`, tag: `T${i + 1}`, logoUrl: null },
    })),
    matches: [] as Row[],
    groups: [] as {
      id: string;
      tournamentId: string;
      name: string;
      order: number;
      teams: { entryId: string }[];
    }[],
    results: [] as Row[],
    tiers: [
      { id: 'p1', fromPlace: 1, toPlace: 1, points: 100 },
      { id: 'p2', fromPlace: 2, toPlace: 2, points: 60 },
      { id: 'p3', fromPlace: 3, toPlace: 4, points: 30 },
    ],
    audits: [] as { action: string; metadata: Row }[],
  };

  const prisma = {
    $queryRaw: jest.fn(() => Promise.resolve([])),
    $transaction: jest.fn(),
    tournament: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === state.tournament.id ? { ...state.tournament } : null),
      ),
      update: jest.fn(({ data }: { data: Row }) => {
        Object.assign(state.tournament, data);
        return Promise.resolve({ ...state.tournament });
      }),
    },
    tournamentTeamEntry: {
      findMany: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(state.entries.filter((e) => matchesWhere(e, where))),
      ),
    },
    tournamentGroup: {
      create: jest.fn(({ data }: { data: Row & { teams: { create: { entryId: string }[] } } }) => {
        const group = {
          id: id('grp'),
          tournamentId: data.tournamentId as string,
          name: data.name as string,
          order: data.order as number,
          teams: data.teams.create,
        };
        state.groups.push(group);
        return Promise.resolve({ id: group.id });
      }),
      findMany: jest.fn(() =>
        Promise.resolve(
          [...state.groups]
            .sort((a, b) => a.order - b.order)
            .map((g) => ({
              ...g,
              teams: g.teams.map((t) => ({
                entryId: t.entryId,
                entry: state.entries.find((e) => e.id === t.entryId)!,
              })),
            })),
        ),
      ),
      deleteMany: jest.fn(() => {
        state.groups = [];
        return Promise.resolve({ count: 0 });
      }),
    },
    match: {
      findMany: jest.fn(() =>
        Promise.resolve(
          [...state.matches].sort((a, b) => (a.matchNumber as number) - (b.matchNumber as number)),
        ),
      ),
      count: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(state.matches.filter((m) => matchesWhere(m, where)).length),
      ),
      create: jest.fn(({ data }: { data: Row }) => {
        const row = {
          nextMatchId: null,
          nextMatchSlot: null,
          loserNextMatchId: null,
          loserNextMatchSlot: null,
          version: 0,
          ...data,
          id: id('m'),
        };
        state.matches.push(row);
        return Promise.resolve({ id: row.id });
      }),
      update: jest.fn(({ where, data }: { where: { id: string }; data: Row }) => {
        const row = state.matches.find((m) => m.id === where.id)!;
        const { version, ...rest } = data;
        Object.assign(row, rest);
        if (version) row.version = (row.version as number) + 1;
        return Promise.resolve(row);
      }),
      deleteMany: jest.fn(({ where }: { where: Row }) => {
        state.matches = state.matches.filter((m) => !matchesWhere(m, where));
        return Promise.resolve({ count: 0 });
      }),
    },
    tournamentPrizeTier: { findMany: jest.fn(() => Promise.resolve(state.tiers)) },
    tournamentResult: {
      deleteMany: jest.fn(() => {
        state.results = [];
        return Promise.resolve({ count: 0 });
      }),
      createMany: jest.fn(({ data }: { data: Row[] }) => {
        state.results.push(...data);
        return Promise.resolve({ count: data.length });
      }),
    },
    auditLog: {
      create: jest.fn(({ data }: { data: { action: string; metadata: Row } }) => {
        state.audits.push({ action: data.action, metadata: data.metadata });
        return Promise.resolve(data);
      }),
    },
  };

  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  const service = new TournamentEngineService(
    prisma as unknown as PrismaService,
    { now: () => NOW },
    { seed: () => SEED },
  );
  return { prisma, state, service };
}

export const actions = (state: { audits: { action: string }[] }) =>
  state.audits.map((a) => a.action);
