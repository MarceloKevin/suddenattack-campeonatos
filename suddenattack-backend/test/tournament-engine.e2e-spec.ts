import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { createTestApp } from './utils/create-test-app';

interface MatchBody {
  id: string;
  matchNumber: number;
  stage: string;
  round: string | null;
  bracketSide: string | null;
  status: string;
  format: 'MD1' | 'MD3' | 'MD5';
  isBye: boolean;
  wo: boolean;
  team1: { entryId: string } | null;
  team2: { entryId: string } | null;
  team1Score: number;
  team2Score: number;
  winnerEntryId: string | null;
}

interface DetailBody {
  id: string;
  status: string;
  champion: { entryId: string } | null;
  groups: { name: string; standings: { position: number; points: number }[] }[];
  matches: MatchBody[];
  bracket: MatchBody[];
}

const WIN: Record<MatchBody['format'], [number, number]> = {
  MD1: [13, 6],
  MD3: [2, 1],
  MD5: [3, 0],
};

describe('Tournament engine (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const run = randomUUID().slice(0, 6);
  let seq = 0;
  let admin: { id: string; token: string };
  let player: { id: string; token: string };

  const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, body?: object) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      payload: body,
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
    });

  const register = async () => {
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
    seq += 1;
    const res = await api('POST', '/auth/register', undefined, {
      name: 'Admin Engine',
      nickname: `e${run}_${seq}`,
      email: `engine_${run}_${seq}@test.local`,
      password: 'senha123',
    });
    const json = res.json<{ accessToken: string; user: { id: string } }>();
    return { id: json.user.id, token: json.accessToken };
  };

  /** Torneio aberto com `n` times confirmados (capitães criados direto no banco). */
  const tournamentWith = async (n: number, overrides: Record<string, unknown> = {}) => {
    seq += 1;
    const res = await api('POST', '/tournaments', admin.token, {
      name: `Torneio ${seq} ${run}`,
      startDate: '2026-11-05',
      endDate: '2026-11-20',
      status: 'open',
      maxTeams: 16,
      prizeTiers: [
        { type: 'single', from: 1, to: 1, reward: 'R$ 500', points: 100 },
        { type: 'single', from: 2, to: 2, points: 50 },
        { type: 'range', from: 3, to: 4, points: 20 },
      ],
      ...overrides,
    });
    expect(res.statusCode).toBe(201);
    const tournamentId = res.json<{ id: string }>().id;
    for (let i = 0; i < n; i += 1) {
      seq += 1;
      const captain = await prisma.user.create({
        data: {
          name: 'Capitão',
          nickname: `ec${run}_${seq}`,
          email: `engine_${run}_${seq}@test.local`,
          passwordHash: 'x',
        },
      });
      const team = await prisma.team.create({
        data: { name: `Time ${run} ${seq}`, tag: `E${seq}${run}`, captainId: captain.id },
      });
      await prisma.tournamentTeamEntry.create({
        data: { tournamentId, teamId: team.id, confirmed: true },
      });
    }
    return tournamentId;
  };

  const detail = async (id: string) => (await api('GET', `/tournaments/${id}`)).json<DetailBody>();

  const result = (id: string, match: MatchBody, winner: 'team1' | 'team2' = 'team1') => {
    const [w, l] = WIN[match.format];
    return api('PUT', `/tournaments/${id}/matches/${match.id}/result`, admin.token, {
      score1: winner === 'team1' ? w : l,
      score2: winner === 'team1' ? l : w,
      winner,
    });
  };

  const playable = (d: DetailBody) =>
    [...d.matches, ...d.bracket]
      .filter((m) => m.status !== 'COMPLETED' && m.team1 && m.team2)
      .sort((a, b) => a.matchNumber - b.matchNumber);

  const playAll = async (id: string) => {
    for (let guard = 0; guard < 100; guard += 1) {
      const next = playable(await detail(id))[0];
      if (!next) return;
      expect((await result(id, next)).statusCode).toBe(200);
    }
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS_CLIENT);
    admin = await register();
    player = await register();
    await prisma.user.update({ where: { id: admin.id }, data: { userType: 'admin' } });
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { endsWith: ` ${run}` } } });
    await prisma.team.deleteMany({ where: { name: { startsWith: `Time ${run}` } } });
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `engine_${run}_` } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('eliminação simples com BYEs: gera, valida placar, encerra e grava colocações', async () => {
    const id = await tournamentWith(5);
    expect(
      (await api('POST', `/tournaments/${id}/bracket/generate`, player.token)).statusCode,
    ).toBe(403);

    const generated = await api('POST', `/tournaments/${id}/bracket/generate`, admin.token);
    expect(generated.statusCode).toBe(200);
    const bracket = generated.json<DetailBody>().bracket;
    expect(bracket.map((m) => m.round)).toEqual([
      'QUARTAS',
      'QUARTAS',
      'QUARTAS',
      'QUARTAS',
      'SEMIFINAL',
      'SEMIFINAL',
      'FINAL',
    ]);
    expect(bracket.filter((m) => m.isBye && m.status === 'COMPLETED')).toHaveLength(3);
    const firstReal = bracket.find((m) => !m.isBye)!;

    const notStarted = await result(id, firstReal);
    expect(notStarted.json()).toMatchObject({ code: 'MATCH_TOURNAMENT_NOT_ACTIVE' });
    await api('POST', `/tournaments/${id}/status`, admin.token, { status: 'active' });

    const invalid = await api(
      'PUT',
      `/tournaments/${id}/matches/${firstReal.id}/result`,
      admin.token,
      {
        score1: 13,
        score2: 2,
        winner: 'team1',
      },
    );
    expect(invalid.json()).toEqual({
      statusCode: 422,
      code: 'MATCH_INVALID_SCORE',
      message: 'Em MD3 o placar é em mapas: o vencedor fica com 2 e o perdedor com 0 ou 1.',
    });
    const draw = await api(
      'PUT',
      `/tournaments/${id}/matches/${firstReal.id}/result`,
      admin.token,
      {
        score1: 1,
        score2: 1,
        winner: 'team1',
      },
    );
    expect(draw.json()).toMatchObject({ code: 'MATCH_DRAW_NOT_ALLOWED' });
    const final = bracket.find((m) => m.round === 'FINAL')!;
    expect((await result(id, final)).json()).toMatchObject({ code: 'MATCH_TEAMS_UNDEFINED' });

    const wo = await api('PUT', `/tournaments/${id}/matches/${firstReal.id}/result`, admin.token, {
      score1: 0,
      score2: 0,
      winner: 'team2',
      wo: true,
    });
    expect(wo.statusCode).toBe(200);
    expect(wo.json<DetailBody>().bracket.find((m) => m.id === firstReal.id)).toMatchObject({
      status: 'COMPLETED',
      wo: true,
      team1Score: 0,
      team2Score: 1,
      winnerEntryId: firstReal.team2!.entryId,
    });

    const regenerate = await api('POST', `/tournaments/${id}/bracket/generate`, admin.token);
    expect(regenerate.json()).toMatchObject({ statusCode: 409, code: 'ENGINE_HAS_PLAYED_MATCHES' });

    await playAll(id);
    const done = await detail(id);
    expect(done.status).toBe('finished');
    const decisive = done.bracket.find((m) => m.round === 'FINAL')!;
    expect(done.champion?.entryId).toBe(decisive.winnerEntryId);

    const results = await prisma.tournamentResult.findMany({
      where: { tournamentId: id },
      orderBy: { placement: 'asc' },
    });
    expect(results.map((r) => [r.placement, r.points])).toEqual([
      [1, 100],
      [2, 50],
      [3, 20],
      [3, 20],
      [5, 0],
    ]);

    // Semifinal com a final jogada não reabre; a final reabre e o torneio volta a active.
    const semi = done.bracket.find((m) => m.round === 'SEMIFINAL' && !m.isBye)!;
    expect(
      (await api('POST', `/tournaments/${id}/matches/${semi.id}/reopen`, admin.token)).json(),
    ).toMatchObject({ statusCode: 409, code: 'MATCH_REOPEN_BLOCKED' });
    const reopened = await api(
      'POST',
      `/tournaments/${id}/matches/${decisive.id}/reopen`,
      admin.token,
    );
    expect(reopened.json<DetailBody>()).toMatchObject({ status: 'active', champion: null });
    expect(await prisma.tournamentResult.count({ where: { tournamentId: id } })).toBe(0);

    const actions = await prisma.auditLog.findMany({
      where: { entityId: id, action: { startsWith: 'tournament.' } },
      orderBy: { createdAt: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'tournament.created',
      'tournament.bracket_generated',
      'tournament.status_changed',
      'tournament.finished',
      'tournament.reopened',
    ]);
  });

  it('resultados simultâneos ficam serializados pelo lock do torneio', async () => {
    const id = await tournamentWith(4);
    await api('POST', `/tournaments/${id}/status`, admin.token, { status: 'active' });
    const { bracket } = (
      await api('POST', `/tournaments/${id}/bracket/generate`, admin.token)
    ).json<DetailBody>();
    const [sf1, sf2] = bracket.filter((m) => m.round === 'SEMIFINAL');
    const [a, b] = await Promise.all([result(id, sf1!), result(id, sf2!, 'team2')]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const final = (await detail(id)).bracket.find((m) => m.round === 'FINAL')!;
    expect(final.team1?.entryId).toBe(sf1!.team1!.entryId);
    expect(final.team2?.entryId).toBe(sf2!.team2!.entryId);
  });

  it('grupos + dupla eliminação: grupos, mata-mata automático e campeão', async () => {
    const id = await tournamentWith(8, {
      structure: 'groups_double_elim',
      groupCount: 2,
      qualifyPerGroup: 2,
    });
    const bracketFirst = await api('POST', `/tournaments/${id}/bracket/generate`, admin.token);
    expect(bracketFirst.json()).toMatchObject({ code: 'ENGINE_GROUPS_MISSING' });

    const groups = await api('POST', `/tournaments/${id}/groups/generate`, admin.token);
    expect(groups.statusCode).toBe(200);
    const body = groups.json<DetailBody>();
    expect(body.groups.map((g) => [g.name, g.standings.length])).toEqual([
      ['GRUPO A', 4],
      ['GRUPO B', 4],
    ]);
    expect(body.matches).toHaveLength(12);
    expect(body.bracket).toEqual([]);

    await api('POST', `/tournaments/${id}/status`, admin.token, { status: 'active' });
    for (const match of body.matches) expect((await result(id, match)).statusCode).toBe(200);

    const afterGroups = await detail(id);
    expect(afterGroups.groups.every((g) => g.standings[0]!.points === 9)).toBe(true);
    expect(afterGroups.bracket.map((m) => m.round)).toEqual([
      'SEMIFINAL',
      'SEMIFINAL',
      'FINAL',
      'LB_R1',
      'LB_FINAL',
      'GRAND_FINAL',
    ]);
    expect(afterGroups.bracket[0]!.matchNumber).toBe(13);

    await playAll(id);
    const done = await detail(id);
    expect(done.status).toBe('finished');
    expect(done.champion?.entryId).toBe(
      done.bracket.find((m) => m.round === 'GRAND_FINAL')!.winnerEntryId,
    );
    const placements = (
      await prisma.tournamentResult.findMany({ where: { tournamentId: id } })
    ).map((r) => r.placement);
    expect(placements.sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 5, 7, 7]);
  });
});
