import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { createTestApp } from './utils/create-test-app';

interface Registrations {
  registered: number;
  confirmed: number;
  limit: number;
  unit: string;
}

interface TournamentBody {
  id: string;
  name: string;
  tag: string;
  status: string;
  structure: string;
  maxTeams: number;
  maxPlayers: number | null;
  groupCount: number | null;
  qualifyPerGroup: number | null;
  startDate: string;
  endDate: string;
  registrations: Registrations;
  phaseFormats: Record<string, string>;
  prizeTiers: { from: number; to: number; label: string; prize: string }[];
  podiumPrizes: Record<string, string | null>;
  rules: { title: string; items: string[] }[];
  maps: { id: string }[];
  groups: {
    name: string;
    standings: {
      position: number;
      entry: { entryId: string; name: string };
      points: number;
      qualifies: boolean;
    }[];
  }[];
}

describe('Tournaments (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const run = randomUUID().slice(0, 6);
  let seq = 0;
  let admin: { id: string; token: string };
  let player: { id: string; token: string };
  let activeMap: string;
  let inactiveMap: string;
  const name = (label: string) => `Torneio ${label} ${run}`;

  const api = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    token?: string,
    body?: object,
  ) =>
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
      name: 'Jogador Torneios',
      nickname: `t${run}_${seq}`,
      email: `tournaments_${run}_${seq}@test.local`,
      password: 'senha123',
    });
    const json = res.json<{ accessToken: string; user: { id: string } }>();
    return { id: json.user.id, token: json.accessToken };
  };

  const createBody = (overrides: Record<string, unknown> = {}) => ({
    name: name('Copa'),
    startDate: '2026-11-05',
    endDate: '2026-11-06',
    maxTeams: 8,
    mapIds: [activeMap],
    prizeTiers: [
      { type: 'single', from: 1, to: 1, reward: 'R$ 500', points: 100 },
      { type: 'range', from: 2, to: 3, points: 40 },
    ],
    ...overrides,
  });

  const create = async (overrides: Record<string, unknown> = {}) => {
    const res = await api('POST', '/tournaments', admin.token, createBody(overrides));
    expect(res.statusCode).toBe(201);
    return res.json<TournamentBody>();
  };

  const confirmedTeams = async (tournamentId: string, count: number) => {
    const entries: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const captain = await register();
      const team = await prisma.team.create({
        data: { name: `Time ${run} ${seq}`, tag: `T${seq}${run}`, captainId: captain.id },
      });
      const entry = await prisma.tournamentTeamEntry.create({
        data: { tournamentId, teamId: team.id, confirmed: true, seed: i + 1 },
      });
      entries.push(entry.id);
    }
    return entries;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS_CLIENT);
    admin = await register();
    player = await register();
    await prisma.user.update({ where: { id: admin.id }, data: { userType: 'admin' } });
    activeMap = (
      await prisma.gameMap.create({
        data: { name: `Mapa T ${run}`, nameKey: `mapat${run}`, imageUrl: 'https://x/a.png' },
      })
    ).id;
    inactiveMap = (
      await prisma.gameMap.create({
        data: {
          name: `Mapa Off ${run}`,
          nameKey: `mapaoff${run}`,
          imageUrl: 'https://x/b.png',
          active: false,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { endsWith: ` ${run}` } } });
    await prisma.team.deleteMany({ where: { name: { startsWith: `Time ${run}` } } });
    await prisma.gameMap.deleteMany({ where: { id: { in: [activeMap, inactiveMap] } } });
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `tournaments_${run}_` } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('ciclo completo: rascunho → aberto → em andamento → encerrado', async () => {
    const t = await create();
    expect(t).toMatchObject({
      status: 'draft',
      structure: 'single_elim',
      tag: 'TORNEIOC',
      startDate: '2026-11-05T03:00:00.000Z',
      endDate: '2026-11-07T02:59:59.999Z',
      registrations: { registered: 0, confirmed: 0, limit: 8, unit: 'teams' },
      phaseFormats: { groups: 'MD1', knockout: 'MD3', final: 'MD5', winnersFinal: 'MD5' },
      rules: [{ title: 'Geral' }],
      maps: [{ id: activeMap }],
    });
    expect(t.prizeTiers.map((p) => [p.label, p.prize])).toEqual([
      ['1º COLOCADO', 'R$ 500 + 100 pontos'],
      ['2º AO 3º COLOCADO', '40 pontos'],
    ]);
    expect(t.podiumPrizes).toEqual({
      first: 'R$ 500 + 100 pontos',
      second: '40 pontos',
      third: '40 pontos',
    });

    // Rascunho é invisível para jogadores.
    expect((await api('GET', `/tournaments/${t.id}`, player.token)).statusCode).toBe(404);
    const publicList = await api('GET', `/tournaments?search=${run}`);
    expect(publicList.json<{ items: TournamentBody[] }>().items.map((x) => x.id)).not.toContain(
      t.id,
    );

    const skip = await api('POST', `/tournaments/${t.id}/status`, admin.token, {
      status: 'active',
    });
    expect(skip.json()).toEqual({
      statusCode: 422,
      code: 'TOURNAMENT_INVALID_TRANSITION',
      message: 'Não é possível mudar o status de "Rascunho" para "Em andamento".',
    });

    const opened = await api('POST', `/tournaments/${t.id}/status`, admin.token, {
      status: 'open',
    });
    expect(opened.statusCode).toBe(200);
    expect((await api('GET', `/tournaments/${t.id}`)).statusCode).toBe(200);

    const early = await api('POST', `/tournaments/${t.id}/status`, admin.token, {
      status: 'active',
    });
    expect(early.json()).toMatchObject({ code: 'TOURNAMENT_NOT_ENOUGH_TEAMS' });

    await confirmedTeams(t.id, 2);
    await prisma.tournamentTeamEntry.create({
      data: { tournamentId: t.id, teamId: null, isMixTeam: true, seed: 9 },
    });
    const listed = await api('GET', `/tournaments?search=${run}&status=open`);
    expect(
      listed.json<{ items: TournamentBody[] }>().items.find((x) => x.id === t.id)?.registrations,
    ).toEqual({ registered: 2, confirmed: 2, limit: 8, unit: 'teams' });

    const backToDraft = await api('POST', `/tournaments/${t.id}/status`, admin.token, {
      status: 'draft',
    });
    expect(backToDraft.json()).toMatchObject({ code: 'TOURNAMENT_HAS_REGISTRATIONS' });

    const tooSmall = await api('PATCH', `/tournaments/${t.id}`, admin.token, { maxTeams: 1 });
    expect(tooSmall.statusCode).toBe(400);

    expect(
      (await api('POST', `/tournaments/${t.id}/status`, admin.token, { status: 'active' }))
        .statusCode,
    ).toBe(200);

    const locked = await api('PATCH', `/tournaments/${t.id}`, admin.token, { maxTeams: 16 });
    expect(locked.json()).toMatchObject({ statusCode: 409, code: 'TOURNAMENT_LOCKED' });
    const info = await api('PATCH', `/tournaments/${t.id}`, admin.token, {
      description: 'Final no sábado',
      maxTeams: 8,
    });
    expect(info.statusCode).toBe(200);
    expect((await api('DELETE', `/tournaments/${t.id}`, admin.token)).json()).toMatchObject({
      code: 'TOURNAMENT_NOT_DELETABLE',
    });

    expect(
      (await api('POST', `/tournaments/${t.id}/status`, admin.token, { status: 'finished' }))
        .statusCode,
    ).toBe(200);
    const reopen = await api('POST', `/tournaments/${t.id}/status`, admin.token, {
      status: 'open',
    });
    expect(reopen.json()).toMatchObject({ code: 'TOURNAMENT_INVALID_TRANSITION' });
    const prizes = await api('PUT', `/tournaments/${t.id}/prize-tiers`, admin.token, {
      prizeTiers: [{ type: 'single', from: 1, to: 1, reward: 'Outro' }],
    });
    expect(prizes.json()).toMatchObject({ code: 'TOURNAMENT_FINISHED_LOCKED' });

    const actions = await prisma.auditLog.findMany({
      where: { entityId: t.id },
      orderBy: { createdAt: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'tournament.created',
      'tournament.status_changed',
      'tournament.status_changed',
      'tournament.updated',
      'tournament.status_changed',
    ]);
  });

  it('premiação, regras e pool de mapas', async () => {
    const t = await create({ name: name('Pool'), status: 'open' });

    const overlap = await api('PUT', `/tournaments/${t.id}/prize-tiers`, admin.token, {
      prizeTiers: [
        { type: 'range', from: 1, to: 4, reward: 'Skin' },
        { type: 'single', from: 4, to: 4, points: 10 },
      ],
    });
    expect(overlap.json()).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message:
        'prizeTiers: As faixas de premiação não podem repetir colocações (4º colocado em mais de uma faixa).',
    });

    const prizes = await api('PUT', `/tournaments/${t.id}/prize-tiers`, admin.token, {
      prizeTiers: [
        { type: 'range', from: 4, to: 8, points: 10 },
        { type: 'single', from: 1, to: 1, reward: 'R$ 1.000' },
      ],
    });
    expect(prizes.json<TournamentBody>().prizeTiers.map((p) => p.label)).toEqual([
      '1º COLOCADO',
      '4º AO 8º COLOCADO',
    ]);

    const rules = await api('PUT', `/tournaments/${t.id}/rules`, admin.token, {
      rules: [
        { title: 'Conduta', items: ['Sem ofensas', ''] },
        { title: '', items: ['ignorada'] },
      ],
    });
    expect(rules.json<TournamentBody>().rules).toEqual([
      expect.objectContaining({ title: 'Conduta', items: ['Sem ofensas'] }),
    ]);

    const inactive = await api('PUT', `/tournaments/${t.id}/maps`, admin.token, {
      mapIds: [activeMap, inactiveMap],
    });
    expect(inactive.json()).toMatchObject({ code: 'TOURNAMENT_MAP_UNAVAILABLE' });
    const repeated = await api('PUT', `/tournaments/${t.id}/maps`, admin.token, {
      mapIds: [activeMap, activeMap],
    });
    expect(repeated.json()).toMatchObject({ message: 'mapIds: Mapa repetido no pool.' });

    expect((await api('DELETE', `/tournaments/${t.id}`, admin.token)).statusCode).toBe(204);
    expect((await api('GET', `/tournaments/${t.id}`, admin.token)).statusCode).toBe(404);
  });

  it('validações de estrutura: MIX, grupos e datas', async () => {
    const maxPlayers = await api(
      'POST',
      '/tournaments',
      admin.token,
      createBody({ maxPlayers: 20 }),
    );
    expect(maxPlayers.json()).toEqual({
      statusCode: 422,
      code: 'TOURNAMENT_INVALID_SETTINGS',
      message: 'O limite de jogadores (maxPlayers) só vale para torneios MIX.',
    });

    const groups = await api('POST', '/tournaments', admin.token, createBody({ groupCount: 2 }));
    expect(groups.json()).toMatchObject({
      message:
        'Quantidade de grupos e classificados por grupo só valem em estruturas com fase de grupos.',
    });

    const dates = await api(
      'POST',
      '/tournaments',
      admin.token,
      createBody({ startDate: '2026-11-06', endDate: '2026-11-05' }),
    );
    expect(dates.json()).toMatchObject({
      message: 'A data de término deve ser igual ou posterior à data de início.',
    });

    const mix = await create({
      name: name('Mix'),
      structure: 'mix_single_elim',
      maxTeams: undefined,
      maxPlayers: 22,
    });
    expect(mix).toMatchObject({
      maxTeams: 4,
      maxPlayers: 22,
      registrations: { registered: 0, confirmed: 0, limit: 22, unit: 'players' },
    });
  });

  it('detalhe com grupos e classificação calculada das partidas', async () => {
    const t = await create({
      name: name('Grupos'),
      structure: 'groups_single_elim',
      groupCount: 2,
      qualifyPerGroup: 1,
      status: 'open',
    });
    expect(t).toMatchObject({ groupCount: 2, qualifyPerGroup: 1 });

    const [a, b] = await confirmedTeams(t.id, 2);
    const group = await prisma.tournamentGroup.create({
      data: {
        tournamentId: t.id,
        name: 'GRUPO A',
        order: 0,
        teams: { create: [{ entryId: a! }, { entryId: b! }] },
      },
    });
    await prisma.match.create({
      data: {
        tournamentId: t.id,
        stage: 'GROUP',
        groupId: group.id,
        matchNumber: 1,
        format: 'MD1',
        team1EntryId: a!,
        team2EntryId: b!,
        team1Score: 5,
        team2Score: 13,
        winnerEntryId: b!,
        status: 'COMPLETED',
      },
    });

    const detail = (await api('GET', `/tournaments/${t.id}`)).json<TournamentBody>();
    expect(detail.groups).toEqual([
      expect.objectContaining({
        name: 'GRUPO A',
        standings: [
          expect.objectContaining({ position: 1, points: 3, qualifies: true }),
          expect.objectContaining({ position: 2, points: 0, qualifies: false }),
        ],
      }),
    ]);
    expect(detail.groups[0]!.standings.map((s) => s.entry.entryId)).toEqual([b, a]);

    const locked = await api('PATCH', `/tournaments/${t.id}`, admin.token, { groupCount: 3 });
    expect(locked.json()).toMatchObject({ code: 'TOURNAMENT_LOCKED' });
  });

  it('escrita exige admin', async () => {
    const body = createBody({ name: name('Proibido') });
    expect((await api('POST', '/tournaments', undefined, body)).statusCode).toBe(401);
    expect((await api('POST', '/tournaments', player.token, body)).json()).toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
    });
    const t = await create({ name: name('Alvo') });
    for (const [method, url, payload] of [
      ['PATCH', `/tournaments/${t.id}`, { name: 'x' }],
      ['DELETE', `/tournaments/${t.id}`, undefined],
      ['PUT', `/tournaments/${t.id}/rules`, { rules: [{ title: 'a', items: ['b'] }] }],
      ['PUT', `/tournaments/${t.id}/maps`, { mapIds: [activeMap] }],
      ['POST', `/tournaments/${t.id}/status`, { status: 'open' }],
    ] as const) {
      expect((await api(method, url, player.token, payload)).statusCode).toBe(403);
    }
    expect((await api('GET', '/tournaments/nao-existe')).json()).toEqual({
      statusCode: 404,
      code: 'TOURNAMENT_NOT_FOUND',
      message: 'Torneio não encontrado.',
    });
  });
});
