import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { seededRandom } from '../src/common/random/seeded-rng';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { drawMixTeams } from '../src/modules/tournament-engine/domain/mix-draw';
import { createTestApp } from './utils/create-test-app';

interface TestUser {
  id: string;
  token: string;
}

interface EntryBody {
  entryId: string;
  name: string;
  isMixTeam: boolean;
  seed: number | null;
  confirmed: boolean;
  lineup: { id: string }[];
  reserves: { id: string }[];
}

interface DrawBody {
  teamCount: number;
  leftOut: number;
  leftOutPlayers: { id: string }[];
  seed: string;
  teams: EntryBody[];
}

describe('Registrations (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const run = randomUUID().slice(0, 6);
  let seq = 0;
  let admin: TestUser;

  const api = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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

  const register = async (): Promise<TestUser> => {
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
    seq += 1;
    const res = await api('POST', '/auth/register', undefined, {
      name: 'Jogador Inscrições',
      nickname: `r${run}_${seq}`,
      email: `registrations_${run}_${seq}@test.local`,
      password: 'senha123',
    });
    const json = res.json<{ accessToken: string; user: { id: string } }>();
    return { id: json.user.id, token: json.accessToken };
  };

  /** Time com o capitão na lineup e `extra` membros fora da escalação. */
  const makeTeam = async (extra: number) => {
    const captain = await register();
    const members = [];
    for (let i = 0; i < extra; i += 1) members.push(await register());
    const team = await prisma.team.create({
      data: {
        name: `Time ${run} ${seq}`,
        tag: `R${seq}${run}`,
        captainId: captain.id,
        memberships: {
          create: [
            { userId: captain.id, role: 'CAPITAO', rosterSlot: 'LINEUP' },
            ...members.map((m) => ({
              userId: m.id,
              role: 'PLAYER' as const,
              rosterSlot: 'FORA' as const,
            })),
          ],
        },
      },
    });
    return { id: team.id, captain, members, all: [captain, ...members].map((u) => u.id) };
  };

  const createTournament = async (overrides: Record<string, unknown>) => {
    const res = await api('POST', '/tournaments', admin.token, {
      name: `Torneio ${seq} ${run}`,
      startDate: '2026-11-05',
      endDate: '2026-11-06',
      status: 'open',
      prizeTiers: [{ type: 'single', from: 1, to: 1, reward: 'R$ 100' }],
      ...overrides,
    });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>().id;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS_CLIENT);
    admin = await register();
    await prisma.user.update({ where: { id: admin.id }, data: { userType: 'admin' } });
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { endsWith: ` ${run}` } } });
    await prisma.team.deleteMany({ where: { name: { startsWith: `Time ${run}` } } });
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `registrations_${run}_` } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('times: inscrição pelo capitão, escalação, confirmação e limites', async () => {
    const tournamentId = await createTournament({ maxTeams: 2 });
    const base = `/tournaments/${tournamentId}/team-entries`;
    const alpha = await makeTeam(7);
    const [l1, l2, l3, l4, r1, r2, extra] = alpha.members.map((m) => m.id);
    const lineup = [alpha.captain.id, l1!, l2!, l3!, l4!];

    const notCaptain = await api('POST', base, alpha.members[0]!.token, {
      lineupPlayerIds: lineup,
    });
    expect(notCaptain.json()).toEqual({
      statusCode: 403,
      code: 'TEAM_CAPTAIN_REQUIRED',
      message: 'Apenas o capitão pode inscrever o time em torneios.',
    });

    const short = await api('POST', base, alpha.captain.token, {
      lineupPlayerIds: lineup.slice(1),
    });
    expect(short.json()).toMatchObject({
      statusCode: 422,
      code: 'REGISTRATION_LINEUP_SIZE',
      message: 'Selecione exatamente 5 jogadores para a Lineup.',
    });
    const outsider = await register();
    const invalid = await api('POST', base, alpha.captain.token, {
      lineupPlayerIds: lineup,
      reservePlayerIds: [outsider.id],
    });
    expect(invalid.json()).toMatchObject({ code: 'REGISTRATION_INVALID_PLAYERS' });
    const noTeam = await api('POST', base, outsider.token, { lineupPlayerIds: lineup });
    expect(noTeam.json()).toMatchObject({ code: 'REGISTRATION_REQUIRES_TEAM' });

    const created = await api('POST', base, alpha.captain.token, {
      lineupPlayerIds: lineup,
      reservePlayerIds: [r1],
    });
    expect(created.statusCode).toBe(201);
    const entry = created.json<EntryBody>();
    expect(entry).toMatchObject({ isMixTeam: false, confirmed: false, seed: null });
    expect(entry.lineup.map((u) => u.id).sort()).toEqual([...lineup].sort());
    expect(entry.reserves.map((u) => u.id)).toEqual([r1]);

    const updated = await api('POST', base, alpha.captain.token, {
      lineupPlayerIds: [alpha.captain.id, l1, l2, l3, extra],
      reservePlayerIds: [r1, r2],
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json<EntryBody>()).toMatchObject({ entryId: entry.entryId });
    expect(updated.json<EntryBody>().reserves).toHaveLength(2);

    // l4 saiu da escalação do Alpha; ao trocar de time pode ser escalado pelo Bravo.
    // r1 continua escalado pelo Alpha: o Bravo não pode escalá-lo.
    const bravo = await makeTeam(4);
    await prisma.teamMembership.updateMany({
      where: { userId: { in: [l4!, r1!] }, leftAt: null },
      data: { leftAt: new Date() },
    });
    await prisma.teamMembership.createMany({
      data: [l4!, r1!].map((userId) => ({
        teamId: bravo.id,
        userId,
        role: 'PLAYER' as const,
        rosterSlot: 'FORA' as const,
      })),
    });
    const conflict = await api('POST', base, bravo.captain.token, {
      lineupPlayerIds: [...bravo.all.slice(0, 4), r1],
    });
    expect(conflict.json()).toMatchObject({
      statusCode: 409,
      code: 'REGISTRATION_PLAYER_IN_OTHER_ENTRY',
    });
    const bravoEntry = await api('POST', base, bravo.captain.token, {
      lineupPlayerIds: [...bravo.all.slice(0, 4), l4],
    });
    expect(bravoEntry.statusCode).toBe(201);
    const bravoId = bravoEntry.json<EntryBody>().entryId;

    // Confirmação (admin), seed e limite de times.
    expect(
      (await api('PATCH', `${base}/${entry.entryId}`, alpha.captain.token, { confirmed: true }))
        .statusCode,
    ).toBe(403);
    const confirmed = await api('PATCH', `${base}/${entry.entryId}`, admin.token, {
      confirmed: true,
      seed: 1,
    });
    expect(confirmed.json<EntryBody>()).toMatchObject({ confirmed: true, seed: 1 });
    const seedTaken = await api('PATCH', `${base}/${bravoId}`, admin.token, { seed: 1 });
    expect(seedTaken.json()).toMatchObject({ statusCode: 409, code: 'REGISTRATION_SEED_TAKEN' });
    expect(
      (await api('PATCH', `${base}/${bravoId}`, admin.token, { confirmed: true })).statusCode,
    ).toBe(200);

    const charlie = await makeTeam(4);
    const full = await api('POST', base, charlie.captain.token, { lineupPlayerIds: charlie.all });
    expect(full.json()).toEqual({
      statusCode: 422,
      code: 'TOURNAMENT_TEAMS_LIMIT',
      message: 'O torneio já atingiu o limite de times.',
    });

    // Retirar só antes da confirmação.
    const withdrawConfirmed = await api('DELETE', `${base}/mine`, alpha.captain.token);
    expect(withdrawConfirmed.json()).toMatchObject({ code: 'REGISTRATION_ALREADY_CONFIRMED' });
    await api('PATCH', `${base}/${bravoId}`, admin.token, { confirmed: false });
    expect((await api('DELETE', `${base}/mine`, bravo.captain.token)).statusCode).toBe(204);
    expect((await api('DELETE', `${base}/mine`, bravo.captain.token)).json()).toMatchObject({
      code: 'REGISTRATION_NOT_FOUND',
    });

    const detail = await api('GET', `/tournaments/${tournamentId}`);
    expect(detail.json<{ registrations: unknown; entries: EntryBody[] }>()).toMatchObject({
      registrations: { registered: 1, confirmed: 1, limit: 2, unit: 'teams' },
      entries: [{ entryId: entry.entryId, confirmed: true, seed: 1 }],
    });

    // Com a vaga liberada, o Charlie entra; depois que o torneio começa, nada muda.
    const charlieEntry = await api('POST', base, charlie.captain.token, {
      lineupPlayerIds: charlie.all,
    });
    expect(charlieEntry.statusCode).toBe(201);
    await api('PATCH', `${base}/${charlieEntry.json<EntryBody>().entryId}`, admin.token, {
      confirmed: true,
    });
    const started = await api('POST', `/tournaments/${tournamentId}/status`, admin.token, {
      status: 'active',
    });
    expect(started.statusCode).toBe(200);
    expect(
      (await api('POST', base, charlie.captain.token, { lineupPlayerIds: charlie.all })).json(),
    ).toMatchObject({ code: 'TOURNAMENT_REGISTRATION_CLOSED' });
    expect(
      (await api('PATCH', `${base}/${entry.entryId}`, admin.token, { confirmed: false })).json(),
    ).toMatchObject({ code: 'REGISTRATION_LOCKED' });

    const actions = await prisma.auditLog.findMany({
      where: { entity: 'TournamentTeamEntry', entityId: { in: [entry.entryId, bravoId] } },
      orderBy: { createdAt: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'tournament_entry.registered',
      'tournament_entry.lineup_updated',
      'tournament_entry.registered',
      'tournament_entry.confirmed',
      'tournament_entry.confirmed',
      'tournament_entry.unconfirmed',
      'tournament_entry.withdrawn',
    ]);
  });

  it('MIX: inscrição individual, aprovação, sorteio com semente auditada e saída', async () => {
    const tournamentId = await createTournament({
      structure: 'mix_single_elim',
      maxPlayers: 12,
    });
    const base = `/tournaments/${tournamentId}`;
    const players: TestUser[] = [];
    for (let i = 0; i < 13; i += 1) players.push(await register());

    for (const p of players) {
      expect((await api('POST', `${base}/player-entries`, p.token)).statusCode).toBe(201);
    }
    expect((await api('POST', `${base}/player-entries`, players[0]!.token)).json()).toMatchObject({
      statusCode: 409,
      code: 'MIX_ALREADY_REGISTERED',
    });
    const teamEntry = await api('POST', `${base}/team-entries`, players[0]!.token, {
      lineupPlayerIds: [],
    });
    expect(teamEntry.json()).toMatchObject({ code: 'TOURNAMENT_IS_MIX' });

    const approve = (p: TestUser, confirmed = true) =>
      api('PATCH', `${base}/player-entries/${p.id}`, admin.token, { confirmed });
    for (const p of players.slice(0, 9)) expect((await approve(p)).statusCode).toBe(200);

    const early = await api('POST', `${base}/mix/draw`, admin.token);
    expect(early.json()).toEqual({
      statusCode: 422,
      code: 'MIX_NOT_ENOUGH_PLAYERS',
      message: 'São necessários ao menos 10 jogadores aprovados para sortear 2 times.',
    });

    for (const p of players.slice(9, 12)) expect((await approve(p)).statusCode).toBe(200);
    expect((await approve(players[12]!)).json()).toEqual({
      statusCode: 422,
      code: 'MIX_APPROVED_LIMIT',
      message: 'Limite de 12 jogadores aprovados atingido.',
    });
    expect((await api('POST', `${base}/mix/draw`, players[0]!.token)).statusCode).toBe(403);

    const drawRes = await api('POST', `${base}/mix/draw`, admin.token);
    expect(drawRes.statusCode).toBe(200);
    const draw = drawRes.json<DrawBody>();
    expect(draw).toMatchObject({ teamCount: 2, leftOut: 2 });
    expect(draw.seed).toMatch(/^[0-9a-f]{64}$/);
    expect(draw.teams.map((t) => [t.name, t.isMixTeam, t.confirmed, t.lineup.length])).toEqual([
      ['MIX #1', true, true, 5],
      ['MIX #2', true, true, 5],
    ]);

    // O AuditLog guarda semente e entrada: o sorteio é reproduzível.
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: tournamentId, action: 'tournament.mix_drawn' },
    });
    const metadata = log.metadata as { seed: string; players: string[]; teams: string[][] };
    expect(metadata.seed).toBe(draw.seed);
    const replay = drawMixTeams(metadata.players, seededRandom(metadata.seed));
    expect(replay.teams).toEqual(metadata.teams);
    expect(draw.teams.map((t) => t.lineup.map((u) => u.id).sort())).toEqual(
      replay.teams.map((t) => [...t].sort()),
    );
    expect(draw.leftOutPlayers.map((u) => u.id).sort()).toEqual([...replay.leftOut].sort());

    const drawnPlayer = players.find((p) => replay.teams[0]!.includes(p.id))!;
    expect((await api('DELETE', `${base}/player-entries/mine`, drawnPlayer.token)).json()).toEqual({
      statusCode: 422,
      code: 'MIX_ALREADY_DRAWN',
      message: 'Os times já foram sorteados. Fale com um admin para sair do MIX.',
    });
    const leftOutPlayer = players.find((p) => replay.leftOut.includes(p.id))!;
    expect(
      (await api('DELETE', `${base}/player-entries/mine`, leftOutPlayer.token)).statusCode,
    ).toBe(204);

    // Desaprovar tira do time; novo sorteio substitui os times anteriores.
    const unapproved = await approve(drawnPlayer, false);
    expect(unapproved.json()).toMatchObject({ confirmed: false, mixTeamEntryId: null });
    const redraw = (await api('POST', `${base}/mix/draw`, admin.token)).json<DrawBody>();
    expect(redraw).toMatchObject({ teamCount: 2, leftOut: 0 });
    expect(redraw.seed).not.toBe(draw.seed);
    expect(await prisma.tournamentTeamEntry.count({ where: { tournamentId } })).toBe(2);
    expect(
      await prisma.tournamentPlayerEntry.count({
        where: { tournamentId, mixTeamEntryId: { not: null } },
      }),
    ).toBe(10);

    const detail = await api('GET', `/tournaments/${tournamentId}`);
    expect(
      detail
        .json<{ entries: EntryBody[]; registrations: unknown }>()
        .entries.map((e) => e.lineup.length),
    ).toEqual([5, 5]);

    const teamTournament = await createTournament({ maxTeams: 4 });
    expect(
      (
        await api('POST', `/tournaments/${teamTournament}/player-entries`, players[0]!.token)
      ).json(),
    ).toMatchObject({ code: 'TOURNAMENT_NOT_MIX' });
    expect(
      (await api('POST', `/tournaments/${teamTournament}/mix/draw`, admin.token)).json(),
    ).toMatchObject({
      code: 'MIX_DRAW_NOT_MIX',
    });
  });
});
