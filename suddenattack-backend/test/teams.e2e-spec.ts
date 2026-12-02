import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { createTestApp } from './utils/create-test-app';

interface Player {
  id: string;
  token: string;
  nickname: string;
}

interface TeamBody {
  id: string;
  tag: string;
  captain: { id: string };
  members: { userId: string; role: string; rosterSlot: string }[];
  formerMembers: { userId: string; kickReason: string | null }[];
  invites: { id: string; user: { id: string } }[] | null;
}

describe('Teams (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const run = randomUUID().slice(0, 5);
  let seq = 0;
  const tournaments: string[] = [];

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

  const clearThrottle = async () => {
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
  };

  const player = async (): Promise<Player> => {
    await clearThrottle();
    seq += 1;
    const res = await api('POST', '/auth/register', undefined, {
      name: 'Jogador Times',
      nickname: `t${run}_${seq}`,
      email: `teams_${run}_${seq}@test.local`,
      password: 'senha123',
    });
    expect(res.statusCode).toBe(201);
    const json = res.json<{ accessToken: string; user: { id: string; nickname: string } }>();
    return { id: json.user.id, token: json.accessToken, nickname: json.user.nickname };
  };

  let tagSeq = 0;
  const createTeam = async (captain: Player) => {
    tagSeq += 1;
    const res = await api('POST', '/teams', captain.token, {
      name: `Time ${run} ${tagSeq}`,
      tag: `${run.slice(0, 3)}${tagSeq}`.toLowerCase(),
      description: 'Line de testes',
    });
    expect(res.statusCode).toBe(201);
    return res.json<TeamBody>();
  };

  /** Coloca jogadores no time direto no banco (para testar limites sem dezenas de chamadas). */
  const addMembers = async (teamId: string, slots: ('LINEUP' | 'RESERVA' | 'FORA')[]) => {
    const players: Player[] = [];
    for (const slot of slots) {
      const p = await player();
      await prisma.teamMembership.create({
        data: {
          teamId,
          userId: p.id,
          rosterSlot: slot,
          role: slot === 'RESERVA' ? 'RESERVA' : 'PLAYER',
        },
      });
      players.push(p);
    }
    return players;
  };

  const errorOf = (res: Awaited<ReturnType<typeof api>>) =>
    res.json<{ statusCode: number; code: string; message: string }>();

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS_CLIENT);
  });

  afterAll(async () => {
    await clearThrottle();
    await prisma.tournament.deleteMany({ where: { id: { in: tournaments } } });
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `teams_${run}_` } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.team.deleteMany({ where: { captainId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('fluxo: criar time → convidar → aceitar → mudar slot → remover', async () => {
    const captain = await player();
    const recruit = await player();

    // criar
    const team = await createTeam(captain);
    expect(team.tag).toBe(team.tag.toUpperCase());
    expect(team.members).toEqual([
      expect.objectContaining({ userId: captain.id, role: 'CAPITAO', rosterSlot: 'LINEUP' }),
    ]);

    // convidar (nickname sem diferenciar maiúsculas)
    const invited = await api('POST', `/teams/${team.id}/invites`, captain.token, {
      nickname: recruit.nickname.toLowerCase(),
    });
    expect(invited.statusCode).toBe(201);
    expect(invited.json<TeamBody>().invites).toEqual([
      expect.objectContaining({ user: expect.objectContaining({ id: recruit.id }) as unknown }),
    ]);

    // aceitar
    const myInvites = await api('GET', '/users/me/invites', recruit.token);
    const [invite] = myInvites.json<{ items: { id: string; team: { id: string } }[] }>().items;
    expect(invite?.team.id).toBe(team.id);
    const accepted = await api('POST', `/invites/${invite!.id}/accept`, recruit.token);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json<TeamBody>().members).toContainEqual(
      expect.objectContaining({ userId: recruit.id, role: 'PLAYER', rosterSlot: 'FORA' }),
    );

    // mudar slot
    const toLineup = await api('PATCH', `/teams/${team.id}/members/${recruit.id}`, captain.token, {
      rosterSlot: 'LINEUP',
    });
    expect(toLineup.json<TeamBody>().members).toContainEqual(
      expect.objectContaining({ userId: recruit.id, role: 'PLAYER', rosterSlot: 'LINEUP' }),
    );
    const toReserve = await api('PATCH', `/teams/${team.id}/members/${recruit.id}`, captain.token, {
      rosterSlot: 'RESERVA',
    });
    expect(toReserve.json<TeamBody>().members).toContainEqual(
      expect.objectContaining({ userId: recruit.id, role: 'RESERVA', rosterSlot: 'RESERVA' }),
    );

    // remover
    const removed = await api('DELETE', `/teams/${team.id}/members/${recruit.id}`, captain.token, {
      reason: 'Inativo há 30 dias',
    });
    expect(removed.statusCode).toBe(204);

    const asCaptain = (await api('GET', `/teams/${team.id}`, captain.token)).json<TeamBody>();
    expect(asCaptain.members.map((m) => m.userId)).toEqual([captain.id]);
    expect(asCaptain.formerMembers).toEqual([
      expect.objectContaining({ userId: recruit.id, kickReason: 'Inativo há 30 dias' }),
    ]);
    const asVisitor = (await api('GET', `/teams/${team.id}`)).json<TeamBody>();
    expect(asVisitor.formerMembers[0]?.kickReason).toBeNull();
    expect(asVisitor.invites).toBeNull();

    const actions = await prisma.auditLog.findMany({
      where: { entityId: team.id },
      orderBy: { createdAt: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'team.created',
      'team.invite_sent',
      'team.invite_accepted',
      'team.roster_slot_changed',
      'team.roster_slot_changed',
      'team.member_removed',
    ]);

    // o ex-membro pode entrar em outro time
    expect(
      (
        await api('POST', '/teams', recruit.token, {
          name: `Novo ${run}`,
          tag: `N${run.slice(0, 3)}`,
        })
      ).statusCode,
    ).toBe(201);
  });

  it('convites seguem as mensagens do frontend', async () => {
    const captain = await player();
    const team = await createTeam(captain);
    const otherCaptain = await player();
    await createTeam(otherCaptain);
    const free = await player();

    const invite = (nickname: string, token = captain.token) =>
      api('POST', `/teams/${team.id}/invites`, token, { nickname });

    expect(errorOf(await invite('ninguem_com_esse_nick'))).toMatchObject({
      statusCode: 404,
      message: 'Nenhum jogador encontrado com esse nickname.',
    });
    expect(errorOf(await invite(captain.nickname)).message).toBe(
      `${captain.nickname} já faz parte do time.`,
    );
    expect(errorOf(await invite(otherCaptain.nickname)).message).toBe(
      `${otherCaptain.nickname} já faz parte de outro time.`,
    );
    expect((await invite(free.nickname)).statusCode).toBe(201);
    expect(errorOf(await invite(free.nickname)).message).toBe(
      `${free.nickname} já tem um convite pendente.`,
    );
    expect(errorOf(await invite(free.nickname, free.token))).toMatchObject({
      statusCode: 403,
      code: 'TEAM_CAPTAIN_REQUIRED',
      message: 'Apenas o capitão pode convidar jogadores.',
    });

    await prisma.team.update({ where: { id: team.id }, data: { maxMembers: 1 } });
    const another = await player();
    expect(errorOf(await invite(another.nickname))).toMatchObject({
      statusCode: 422,
      message: 'O time já atingiu o limite de 1 jogadores.',
    });

    // Aceitar com o time cheio também é barrado.
    const [pending] = (await api('GET', '/users/me/invites', free.token)).json<{
      items: { id: string }[];
    }>().items;
    expect(errorOf(await api('POST', `/invites/${pending!.id}/accept`, free.token)).code).toBe(
      'TEAM_FULL',
    );

    // Capitão cancela; o convite some da lista do jogador.
    await prisma.team.update({ where: { id: team.id }, data: { maxMembers: 10 } });
    expect(
      (await api('DELETE', `/teams/${team.id}/invites/${pending!.id}`, captain.token)).statusCode,
    ).toBe(204);
    expect(
      (await api('GET', '/users/me/invites', free.token)).json<{ items: unknown[] }>().items,
    ).toHaveLength(0);
  });

  it('usuário só pode ter um time ativo; TAG única sem diferenciar maiúsculas', async () => {
    const captain = await player();
    const team = await createTeam(captain);

    const second = await api('POST', '/teams', captain.token, { name: `Outro ${run}`, tag: 'ZZ9' });
    expect(errorOf(second).code).toBe('TEAM_ALREADY_IN_TEAM');

    const someone = await player();
    const sameTag = await api('POST', '/teams', someone.token, {
      name: `Outro nome ${run}`,
      tag: team.tag.toLowerCase(),
    });
    expect(errorOf(sameTag)).toMatchObject({
      code: 'TEAM_TAG_TAKEN',
      message: 'Já existe um time com essa TAG.',
    });

    const badTag = await api('POST', '/teams', someone.token, {
      name: `X ${run}`,
      tag: 'TAGLONGA',
    });
    expect(errorOf(badTag).message).toBe('tag: A TAG deve ter de 2 a 5 letras ou números.');
  });

  it('limites da escalação: Lineup 5 e Reserva 2', async () => {
    const captain = await player();
    const team = await createTeam(captain);
    const [, , , , extra, , , bench] = await addMembers(team.id, [
      'LINEUP',
      'LINEUP',
      'LINEUP',
      'LINEUP',
      'FORA',
      'RESERVA',
      'RESERVA',
      'FORA',
    ]);
    const move = (p: Player, rosterSlot: string) =>
      api('PATCH', `/teams/${team.id}/members/${p.id}`, captain.token, { rosterSlot });

    expect(errorOf(await move(extra!, 'LINEUP'))).toMatchObject({
      code: 'ROSTER_LINEUP_FULL',
      message: 'A Lineup já está completa (5/5).',
    });
    expect(errorOf(await move(bench!, 'RESERVA'))).toMatchObject({
      code: 'ROSTER_RESERVES_FULL',
      message: 'As reservas já estão completas (2/2).',
    });
    expect(errorOf(await move({ id: 'nao-membro' } as Player, 'LINEUP')).message).toBe(
      'Jogador não encontrado.',
    );
  });

  it('pedidos de entrada: o capitão aceita ou recusa', async () => {
    const captain = await player();
    const team = await createTeam(captain);
    const applicant = await player();
    const declined = await player();

    const request = await api('POST', `/teams/${team.id}/join-requests`, applicant.token);
    expect(request.statusCode).toBe(201);
    expect(
      errorOf(await api('POST', `/teams/${team.id}/join-requests`, applicant.token)).code,
    ).toBe('TEAM_JOIN_REQUEST_ALREADY_PENDING');
    await api('POST', `/teams/${team.id}/join-requests`, declined.token);

    expect((await api('GET', `/teams/${team.id}/join-requests`, applicant.token)).statusCode).toBe(
      403,
    );
    const list = (await api('GET', `/teams/${team.id}/join-requests`, captain.token)).json<{
      items: { id: string; user: { id: string } }[];
    }>().items;
    expect(list.map((r) => r.user.id).sort()).toEqual([applicant.id, declined.id].sort());

    const toAccept = list.find((r) => r.user.id === applicant.id)!;
    const toDecline = list.find((r) => r.user.id === declined.id)!;
    expect(
      (await api('POST', `/join-requests/${toAccept.id}/accept`, captain.token))
        .json<TeamBody>()
        .members.map((m) => m.userId),
    ).toContain(applicant.id);
    expect(
      (await api('POST', `/join-requests/${toDecline.id}/decline`, captain.token)).statusCode,
    ).toBe(204);
    expect(
      (await api('GET', `/teams/${team.id}/join-requests`, captain.token)).json<{
        items: unknown[];
      }>().items,
    ).toHaveLength(0);
  });

  it('capitão não sai nem é removido sem transferir a capitania', async () => {
    const captain = await player();
    const team = await createTeam(captain);
    const [heir] = await addMembers(team.id, ['LINEUP']);

    expect(errorOf(await api('POST', `/teams/${team.id}/leave`, captain.token))).toMatchObject({
      code: 'TEAM_CAPTAIN_MUST_TRANSFER',
    });
    expect(
      errorOf(await api('DELETE', `/teams/${team.id}/members/${captain.id}`, captain.token))
        .message,
    ).toBe('O capitão não pode ser removido do time.');
    expect(
      errorOf(await api('DELETE', `/teams/${team.id}/members/${captain.id}`, heir!.token)).message,
    ).toBe('Apenas o capitão pode remover jogadores.');

    const transferred = await api('POST', `/teams/${team.id}/transfer-captain`, captain.token, {
      userId: heir!.id,
    });
    expect(transferred.statusCode).toBe(200);
    const body = transferred.json<TeamBody>();
    expect(body.captain.id).toBe(heir!.id);
    expect(body.members).toContainEqual(
      expect.objectContaining({ userId: heir!.id, role: 'CAPITAO' }),
    );
    expect(body.members).toContainEqual(
      expect.objectContaining({ userId: captain.id, role: 'PLAYER', rosterSlot: 'LINEUP' }),
    );

    expect((await api('POST', `/teams/${team.id}/leave`, captain.token)).statusCode).toBe(204);
    expect(errorOf(await api('POST', `/teams/${team.id}/leave`, captain.token)).code).toBe(
      'TEAM_NOT_A_MEMBER',
    );
  });

  it('excluir: bloqueia com torneio em andamento; remove inscrições de torneios não iniciados', async () => {
    const captain = await player();
    const team = await createTeam(captain);
    const tournament = (status: 'open' | 'active') =>
      prisma.tournament.create({
        data: {
          name: `Copa ${status} ${run}`,
          tag: 'T',
          status,
          startDate: new Date('2026-12-01T22:00:00Z'),
          endDate: new Date('2026-12-05T22:00:00Z'),
          maxTeams: 8,
          entries: { create: { teamId: team.id, confirmed: true } },
        },
      });
    const open = await tournament('open');
    const active = await tournament('active');
    tournaments.push(open.id, active.id);

    expect(errorOf(await api('DELETE', `/teams/${team.id}`, captain.token))).toMatchObject({
      statusCode: 409,
      code: 'TEAM_IN_ACTIVE_TOURNAMENT',
    });

    await prisma.tournament.update({ where: { id: active.id }, data: { status: 'finished' } });
    expect((await api('DELETE', `/teams/${team.id}`, captain.token)).statusCode).toBe(204);

    expect((await api('GET', `/teams/${team.id}`)).statusCode).toBe(404);
    expect(await prisma.tournamentTeamEntry.count({ where: { tournamentId: open.id } })).toBe(0);
    expect(await prisma.tournamentTeamEntry.count({ where: { tournamentId: active.id } })).toBe(1);
    // O ex-capitão está livre para criar outro time com a mesma TAG.
    const again = await api('POST', '/teams', captain.token, {
      name: `Refeito ${run}`,
      tag: team.tag,
    });
    expect(again.statusCode).toBe(201);
  });

  it('busca, partidas e estatísticas do time', async () => {
    const captain = await player();
    const team = await createTeam(captain);
    const rival = await player();
    const rivalTeam = await createTeam(rival);
    const tour = await prisma.tournament.create({
      data: {
        name: `Copa Partidas ${run}`,
        tag: 'P',
        status: 'active',
        startDate: new Date('2026-11-01T22:00:00Z'),
        endDate: new Date('2026-11-05T22:00:00Z'),
        maxTeams: 4,
      },
    });
    tournaments.push(tour.id);
    const [mine, theirs] = await Promise.all(
      [team.id, rivalTeam.id].map((teamId) =>
        prisma.tournamentTeamEntry.create({ data: { tournamentId: tour.id, teamId } }),
      ),
    );
    const base = {
      tournamentId: tour.id,
      stage: 'BRACKET' as const,
      bracketSide: 'winners' as const,
      format: 'MD3' as const,
    };
    await prisma.match.create({
      data: {
        ...base,
        round: 'SEMIFINAL',
        matchNumber: 1,
        team1EntryId: theirs!.id,
        team2EntryId: mine!.id,
        team1Score: 1,
        team2Score: 2,
        winnerEntryId: mine!.id,
        status: 'COMPLETED',
        scheduledAt: new Date('2026-11-02T22:00:00Z'),
      },
    });
    await prisma.match.create({
      data: {
        ...base,
        round: 'FINAL',
        matchNumber: 2,
        team1EntryId: mine!.id,
        status: 'SCHEDULED',
        scheduledAt: new Date('2026-11-05T22:00:00Z'),
      },
    });

    // A busca também casa com o nickname do capitão; outros times desta execução podem aparecer.
    const search = await api('GET', `/teams?search=${encodeURIComponent(team.tag)}`);
    expect(search.json<{ items: { id: string; membersCount: number }[] }>().items).toContainEqual(
      expect.objectContaining({ id: team.id, membersCount: 1 }),
    );

    const matches = (await api('GET', `/teams/${team.id}/matches`)).json<{
      items: {
        result: string | null;
        status: string;
        opponent: { name: string } | null;
        myScore: number;
      }[];
    }>().items;
    expect(matches).toEqual([
      expect.objectContaining({ status: 'SCHEDULED', result: null, opponent: null }),
      expect.objectContaining({ status: 'COMPLETED', result: 'VITÓRIA', myScore: 2 }),
    ]);

    const detail = (await api('GET', `/teams/${team.id}`)).json<{
      stats: Record<string, number>;
    }>();
    expect(detail.stats).toMatchObject({ matches: 1, wins: 1, losses: 0, winRate: 100 });
  });
});
