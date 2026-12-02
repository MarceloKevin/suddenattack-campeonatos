import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { THROTTLE_KEY_PREFIX } from '../src/common/throttling/redis-throttler.storage';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/infra/redis/redis.constants';
import { createTestApp } from './utils/create-test-app';

interface Account {
  id: string;
  token: string;
  email: string;
  nickname: string;
}

describe('Users (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const run = randomUUID().slice(0, 6);
  let seq = 0;
  let alice: Account;
  let bob: Account;
  let admin: Account;
  const created = { tournaments: [] as string[] };

  const request = (
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    options: { token?: string; body?: object } = {},
  ) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      payload: options.body,
      headers: options.token ? { authorization: `Bearer ${options.token}` } : undefined,
    });

  const register = async (): Promise<Account> => {
    seq += 1;
    const body = {
      name: 'Jogador E2E',
      nickname: `u${run}_${seq}`,
      email: `users_${run}_${seq}@test.local`,
      password: 'senha123',
    };
    const res = await request('POST', '/auth/register', { body });
    expect(res.statusCode).toBe(201);
    const json = res.json<{ accessToken: string; user: { id: string; nickname: string } }>();
    return {
      id: json.user.id,
      token: json.accessToken,
      email: body.email,
      nickname: json.user.nickname,
    };
  };

  const login = async (email: string, password = 'senha123') =>
    request('POST', '/auth/login', { body: { email, password } });

  const clearThrottle = async () => {
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS_CLIENT);
    await clearThrottle();
    alice = await register();
    bob = await register();
    admin = await register();
    await prisma.user.update({ where: { id: admin.id }, data: { userType: 'admin' } });
  });

  beforeEach(clearThrottle);

  afterAll(async () => {
    await clearThrottle();
    await prisma.tournament.deleteMany({ where: { id: { in: created.tournaments } } });
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `users_${run}_` } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.team.deleteMany({ where: { captainId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  describe('PATCH /users/me', () => {
    it('atualiza o perfil com URL sanitizada e redes normalizadas', async () => {
      const res = await request('PATCH', '/users/me', {
        token: alice.token,
        body: {
          customUrl: `  Alice_${run}!! `,
          knownAs: 'a sniper da Provence',
          description: 'Jogo de SNA desde 2012.',
          inGameRole: 'SNA',
          socialLinks: { instagram: `https://www.instagram.com/alice.${run}/`, twitch: '' },
        },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        id: alice.id,
        email: alice.email,
        customUrl: `alice_${run}`,
        knownAs: 'a sniper da Provence',
        inGameRole: 'SNA',
        socialLinks: { instagram: `alice.${run}` },
      });

      const cleared = await request('PATCH', '/users/me', {
        token: alice.token,
        body: { knownAs: '' },
      });
      expect(cleared.json()).toMatchObject({ knownAs: null, inGameRole: 'SNA' });
    });

    it('valida campos e recusa campos que não são editáveis aqui', async () => {
      const badHandle = await request('PATCH', '/users/me', {
        token: alice.token,
        body: { socialLinks: { twitter: 'handle_grande_demais' } },
      });
      expect(badHandle.statusCode).toBe(400);
      expect(badHandle.json()).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'socialLinks.twitter: Usuário do Twitter/X inválido.',
      });

      for (const body of [
        { avatarUrl: 'data:image/png;base64,AAAA' },
        { email: 'outro@test.local' },
        { userType: 'admin_master' },
      ]) {
        expect((await request('PATCH', '/users/me', { token: alice.token, body })).statusCode).toBe(
          400,
        );
      }
    });

    it('recusa nickname e URL de outro jogador', async () => {
      const nickname = await request('PATCH', '/users/me', {
        token: bob.token,
        body: { nickname: alice.nickname.toLowerCase() },
      });
      expect(nickname.statusCode).toBe(409);
      expect(nickname.json()).toMatchObject({ code: 'USER_NICKNAME_TAKEN' });

      const url = await request('PATCH', '/users/me', {
        token: bob.token,
        body: { customUrl: `ALICE_${run}` },
      });
      expect(url.json()).toMatchObject({ code: 'USER_CUSTOM_URL_TAKEN' });
    });

    it('exige login', async () => {
      expect((await request('PATCH', '/users/me', { body: { name: 'X' } })).statusCode).toBe(401);
    });
  });

  describe('perfil, busca e partidas', () => {
    beforeAll(async () => {
      // Torneio com as partidas de alice: vitória, derrota, uma agendada e um BYE (não contam).
      const [teamA, teamB] = await Promise.all(
        [alice, bob].map((owner, i) =>
          prisma.team.create({
            data: {
              name: `Time ${run} ${i}`,
              tag: `T${run}${i}`,
              captainId: owner.id,
              memberships: {
                create: { userId: owner.id, role: 'CAPITAO', rosterSlot: 'LINEUP' },
              },
            },
          }),
        ),
      );
      const tournament = await prisma.tournament.create({
        data: {
          name: `Copa E2E ${run}`,
          tag: 'E2E',
          status: 'finished',
          structure: 'single_elim',
          startDate: new Date('2026-09-01T22:00:00Z'),
          endDate: new Date('2026-09-10T22:00:00Z'),
          maxTeams: 4,
        },
      });
      created.tournaments.push(tournament.id);
      const [entryA, entryB] = await Promise.all(
        [teamA!, teamB!].map((team) =>
          prisma.tournamentTeamEntry.create({
            data: { tournamentId: tournament.id, teamId: team.id, confirmed: true },
          }),
        ),
      );
      await prisma.tournamentEntryPlayer.createMany({
        data: [
          { entryId: entryA!.id, tournamentId: tournament.id, userId: alice.id, slot: 'LINEUP' },
          { entryId: entryB!.id, tournamentId: tournament.id, userId: bob.id, slot: 'LINEUP' },
        ],
      });
      const map = await prisma.gameMap.findFirst();
      const base = {
        tournamentId: tournament.id,
        stage: 'BRACKET' as const,
        bracketSide: 'winners' as const,
        format: 'MD3' as const,
        team1EntryId: entryA!.id,
        team2EntryId: entryB!.id,
      };
      await prisma.match.create({
        data: {
          ...base,
          round: 'SEMIFINAL',
          matchNumber: 1,
          status: 'COMPLETED',
          team1Score: 2,
          team2Score: 1,
          winnerEntryId: entryA!.id,
          scheduledAt: new Date('2026-09-05T22:00:00Z'),
          maps: map ? { create: { mapId: map.id, order: 1, status: 'PICKED' } } : undefined,
        },
      });
      await prisma.match.create({
        data: {
          ...base,
          round: 'FINAL',
          matchNumber: 2,
          status: 'COMPLETED',
          team1Score: 1,
          team2Score: 3,
          winnerEntryId: entryB!.id,
          scheduledAt: new Date('2026-09-10T22:00:00Z'),
        },
      });
      await prisma.match.create({
        data: { ...base, round: 'QUARTAS', matchNumber: 3, status: 'SCHEDULED' },
      });
      await prisma.match.create({
        data: {
          ...base,
          round: 'QUARTAS',
          matchNumber: 4,
          team2EntryId: null,
          status: 'COMPLETED',
          isBye: true,
          winnerEntryId: entryA!.id,
        },
      });
      await prisma.tournamentResult.create({
        data: { tournamentId: tournament.id, entryId: entryB!.id, placement: 1, points: 100 },
      });
      await prisma.tournamentResult.create({
        data: { tournamentId: tournament.id, entryId: entryA!.id, placement: 2, points: 80 },
      });
    });

    it('perfil público por URL personalizada ou ID, sem e-mail', async () => {
      const byUrl = await request('GET', `/users/ALICE_${run}`);
      expect(byUrl.statusCode).toBe(200);
      const profile = byUrl.json<Record<string, unknown>>();
      expect(profile).not.toHaveProperty('email');
      expect(profile).toMatchObject({
        id: alice.id,
        customUrl: `alice_${run}`,
        team: { tag: `T${run}0`, role: 'CAPITAO', isCaptain: true },
        stats: { matches: 2, wins: 1, losses: 1, winRate: 50, kdRatio: 0, headshots: 0, mvps: 0 },
        achievements: [{ tournamentName: `Copa E2E ${run}`, placement: 2, points: 80 }],
        recentMatches: [
          { result: 'DERROTA', myScore: 1, opponentScore: 3, format: 'MD3' },
          { result: 'VITÓRIA', myScore: 2, opponentScore: 1 },
        ],
      });

      const byId = await request('GET', `/users/${alice.id}`);
      expect(byId.json()).toMatchObject({ id: alice.id });

      const bobProfile = await request('GET', `/users/${bob.id}`);
      const titles = bobProfile.json<{ titlesByFormat: { structure: string; count: number }[] }>()
        .titlesByFormat;
      expect(titles.find((t) => t.structure === 'single_elim')?.count).toBe(1);
    });

    it('partidas do jogador, paginadas e mais recentes primeiro', async () => {
      const first = await request('GET', `/users/${alice.id}/matches?limit=1`);
      expect(first.statusCode).toBe(200);
      const page1 = first.json<{
        items: { result: string; opponent: { name: string } }[];
        nextCursor: string;
      }>();
      expect(page1.items).toHaveLength(1);
      expect(page1.items[0]).toMatchObject({
        result: 'DERROTA',
        opponent: { name: `Time ${run} 1` },
      });
      expect(page1.nextCursor).toEqual(expect.any(String));

      const second = await request(
        'GET',
        `/users/${alice.id}/matches?limit=1&cursor=${page1.nextCursor}`,
      );
      const page2 = second.json<{
        items: { result: string; map: string | null }[];
        nextCursor: null;
      }>();
      expect(page2.items[0]).toMatchObject({ result: 'VITÓRIA' });
      expect(page2.nextCursor).toBeNull();
    });

    it('busca por nickname ou "conhecido como"', async () => {
      const byNickname = await request('GET', `/users?search=u${run}`);
      expect(byNickname.json<{ items: { id: string }[] }>().items.map((u) => u.id)).toEqual(
        expect.arrayContaining([alice.id, bob.id, admin.id]),
      );

      await request('PATCH', '/users/me', {
        token: bob.token,
        body: { knownAs: `o rifle da Provence ${run}` },
      });
      const byKnownAs = await request(
        'GET',
        `/users?search=${encodeURIComponent(`PROVENCE ${run}`)}`,
      );
      const items = byKnownAs.json<{ items: { id: string; email?: string }[] }>().items;
      expect(items.map((u) => u.id)).toEqual([bob.id]);
      expect(items[0]).not.toHaveProperty('email');
    });

    it('jogador inexistente', async () => {
      const res = await request('GET', '/users/ninguem-com-essa-url');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({
        code: 'USER_NOT_FOUND',
        message: 'Jogador não encontrado.',
      });
    });
  });

  describe('PATCH /users/:id/stats', () => {
    it('só admin edita K/D, headshots e MVPs', async () => {
      const forbidden = await request('PATCH', `/users/${bob.id}/stats`, {
        token: alice.token,
        body: { kdRatio: 9.99 },
      });
      expect(forbidden.statusCode).toBe(403);
      expect(forbidden.json()).toMatchObject({ code: 'FORBIDDEN' });

      const res = await request('PATCH', `/users/${bob.id}/stats`, {
        token: admin.token,
        body: { kdRatio: 1.84, headshots: 432, mvps: 18 },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ kdRatio: 1.84, headshots: 432, mvps: 18, matches: 2 });
      expect(
        await prisma.auditLog.count({
          where: { actorId: admin.id, action: 'user.stats_updated', entityId: bob.id },
        }),
      ).toBe(1);
    });
  });

  describe('PATCH /users/me/password', () => {
    it('troca a senha, mantém esta sessão e encerra as outras', async () => {
      const account = await register();
      const otherDevice = (await login(account.email)).json<{ accessToken: string }>().accessToken;

      const wrong = await request('PATCH', '/users/me/password', {
        token: account.token,
        body: { currentPassword: 'errada', newPassword: 'nova-senha' },
      });
      expect(wrong.statusCode).toBe(422);
      expect(wrong.json()).toMatchObject({ code: 'USER_CURRENT_PASSWORD_INVALID' });

      const ok = await request('PATCH', '/users/me/password', {
        token: account.token,
        body: { currentPassword: 'senha123', newPassword: 'nova-senha' },
      });
      expect(ok.statusCode).toBe(204);

      expect((await request('GET', '/auth/me', { token: account.token })).statusCode).toBe(200);
      expect((await request('GET', '/auth/me', { token: otherDevice })).statusCode).toBe(401);
      expect((await login(account.email)).statusCode).toBe(401);
      expect((await login(account.email, 'nova-senha')).statusCode).toBe(200);
    });
  });

  describe('contas desativadas', () => {
    it('somem para visitantes, mas aparecem para admin', async () => {
      const account = await register();
      await prisma.user.update({ where: { id: account.id }, data: { accountActive: false } });

      expect((await request('GET', `/users/${account.id}`)).statusCode).toBe(404);
      expect(
        (await request('GET', `/users/${account.id}`, { token: admin.token })).statusCode,
      ).toBe(200);
      const search = await request('GET', `/users?search=${account.nickname}`);
      expect(search.json<{ items: unknown[] }>().items).toHaveLength(0);
    });
  });
});
