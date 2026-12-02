import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { validateEnv } from '../src/config/env';
import { PrismaModule } from '../src/infra/prisma/prisma.module';
import { PrismaService } from '../src/infra/prisma/prisma.service';

/**
 * Garante as regras que vivem no banco (citext, índices parciais, CHECKs e FKs compostas)
 * e não aparecem no schema.prisma de forma óbvia. Requer `docker compose up -d` + migrations.
 */
describe('Restrições do banco (e2e)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  let seq = 0;
  const created = { users: [] as string[], teams: [] as string[], tournaments: [] as string[] };

  const unique = (prefix: string) => `${prefix}_${run}_${++seq}`;

  const createUser = async (overrides: { nickname?: string; email?: string } = {}) => {
    const nickname = overrides.nickname ?? unique('NICK').toUpperCase();
    const user = await prisma.user.create({
      data: {
        name: 'Jogador de Teste',
        nickname,
        email: overrides.email ?? `${nickname.toLowerCase()}@test.local`,
        passwordHash: 'hash',
      },
    });
    created.users.push(user.id);
    return user;
  };

  const createTeam = async (captainId: string, tag = unique('T').toUpperCase()) => {
    const team = await prisma.team.create({
      data: {
        name: unique('Time'),
        tag,
        captainId,
        memberships: { create: { userId: captainId, role: 'CAPITAO', rosterSlot: 'LINEUP' } },
      },
    });
    created.teams.push(team.id);
    return team;
  };

  const createTournament = async () => {
    const tournament = await prisma.tournament.create({
      data: {
        name: unique('Copa'),
        tag: 'COPA',
        startDate: new Date('2026-11-05T22:00:00Z'),
        endDate: new Date('2026-11-10T22:00:00Z'),
        maxTeams: 8,
      },
    });
    created.tournaments.push(tournament.id);
    return tournament;
  };

  const errorOf = async (promise: Promise<unknown>): Promise<Error & { code?: string }> => {
    try {
      await promise;
    } catch (error) {
      return error as Error & { code?: string };
    }
    throw new Error('A operação deveria ter falhado.');
  };

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }), PrismaModule],
    }).compile();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { id: { in: created.tournaments } } });
    await prisma.team.deleteMany({ where: { id: { in: created.teams } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    await moduleRef.close();
  });

  describe('usuários', () => {
    it('nickname e e-mail são únicos sem diferenciar maiúsculas', async () => {
      const user = await createUser();

      const byNickname = await prisma.user.findUnique({
        where: { nickname: user.nickname.toLowerCase() },
      });
      expect(byNickname?.id).toBe(user.id);

      const duplicateNickname = await errorOf(
        createUser({ nickname: user.nickname.toLowerCase(), email: `${unique('x')}@test.local` }),
      );
      expect(duplicateNickname.code).toBe('P2002');

      const duplicateEmail = await errorOf(createUser({ email: user.email.toUpperCase() }));
      expect(duplicateEmail.code).toBe('P2002');
    });
  });

  describe('times', () => {
    it('usuário só pode ter um time ativo; ex-membro pode entrar em outro', async () => {
      const captainA = await createUser();
      const captainB = await createUser();
      const player = await createUser();
      const teamA = await createTeam(captainA.id);
      const teamB = await createTeam(captainB.id);

      const membership = await prisma.teamMembership.create({
        data: { teamId: teamA.id, userId: player.id },
      });
      const secondActive = await errorOf(
        prisma.teamMembership.create({ data: { teamId: teamB.id, userId: player.id } }),
      );
      expect(secondActive.code).toBe('P2002');

      await prisma.teamMembership.update({
        where: { id: membership.id },
        data: { leftAt: new Date(), kickReason: 'Saiu do time' },
      });
      await expect(
        prisma.teamMembership.create({ data: { teamId: teamB.id, userId: player.id } }),
      ).resolves.toBeDefined();
    });

    it('time tem no máximo um capitão ativo', async () => {
      const captain = await createUser();
      const other = await createUser();
      const team = await createTeam(captain.id);

      const error = await errorOf(
        prisma.teamMembership.create({
          data: { teamId: team.id, userId: other.id, role: 'CAPITAO' },
        }),
      );
      expect(error.code).toBe('P2002');
    });

    it('tag é única (sem diferenciar maiúsculas) apenas entre times não excluídos', async () => {
      const tag = unique('TAG').toUpperCase();
      const first = await createTeam((await createUser()).id, tag);

      const duplicate = await errorOf(createTeam((await createUser()).id, tag.toLowerCase()));
      expect(duplicate.code).toBe('P2002');

      await prisma.team.update({ where: { id: first.id }, data: { deletedAt: new Date() } });
      await expect(createTeam((await createUser()).id, tag)).resolves.toBeDefined();
    });

    it('só um convite pendente por time e jogador', async () => {
      const captain = await createUser();
      const player = await createUser();
      const team = await createTeam(captain.id);
      const invite = { teamId: team.id, userId: player.id, invitedById: captain.id };

      const first = await prisma.teamInvite.create({ data: invite });
      expect((await errorOf(prisma.teamInvite.create({ data: invite }))).code).toBe('P2002');

      await prisma.teamInvite.update({ where: { id: first.id }, data: { status: 'DECLINED' } });
      await expect(prisma.teamInvite.create({ data: invite })).resolves.toBeDefined();
    });
  });

  describe('torneios e partidas', () => {
    it('jogador não pode estar em duas inscrições do mesmo torneio', async () => {
      const tournament = await createTournament();
      const player = await createUser();
      const entryA = await prisma.tournamentTeamEntry.create({
        data: {
          tournamentId: tournament.id,
          teamId: (await createTeam((await createUser()).id)).id,
        },
      });
      const entryB = await prisma.tournamentTeamEntry.create({
        data: {
          tournamentId: tournament.id,
          teamId: (await createTeam((await createUser()).id)).id,
        },
      });

      await prisma.tournamentEntryPlayer.create({
        data: {
          entryId: entryA.id,
          tournamentId: tournament.id,
          userId: player.id,
          slot: 'LINEUP',
        },
      });
      const error = await errorOf(
        prisma.tournamentEntryPlayer.create({
          data: {
            entryId: entryB.id,
            tournamentId: tournament.id,
            userId: player.id,
            slot: 'RESERVA',
          },
        }),
      );
      expect(error.code).toBe('P2002');
    });

    it('escalação precisa apontar para inscrição do mesmo torneio (FK composta)', async () => {
      const tournamentA = await createTournament();
      const tournamentB = await createTournament();
      const entry = await prisma.tournamentTeamEntry.create({
        data: {
          tournamentId: tournamentA.id,
          teamId: (await createTeam((await createUser()).id)).id,
        },
      });

      const error = await errorOf(
        prisma.tournamentEntryPlayer.create({
          data: {
            entryId: entry.id,
            tournamentId: tournamentB.id,
            userId: (await createUser()).id,
            slot: 'LINEUP',
          },
        }),
      );
      expect(error.code).toBe('P2003');
    });

    it('inscrição MIX não tem time e inscrição normal tem', async () => {
      const tournament = await createTournament();

      await expect(
        prisma.tournamentTeamEntry.create({
          data: { tournamentId: tournament.id, isMixTeam: true, seed: 1 },
        }),
      ).resolves.toBeDefined();
      const error = await errorOf(
        prisma.tournamentTeamEntry.create({ data: { tournamentId: tournament.id } }),
      );
      expect(error.message).toContain('tournament_team_entries_mix_check');
    });

    it('vencedor da partida precisa ser um dos dois times e a fase precisa ser coerente', async () => {
      const tournament = await createTournament();
      const [entry1, entry2, outsider] = await Promise.all(
        [1, 2, 3].map((seed) =>
          prisma.tournamentTeamEntry.create({
            data: { tournamentId: tournament.id, isMixTeam: true, seed },
          }),
        ),
      );
      const base = {
        tournamentId: tournament.id,
        stage: 'BRACKET' as const,
        round: 'FINAL' as const,
        bracketSide: 'winners' as const,
        format: 'MD5' as const,
        team1EntryId: entry1!.id,
        team2EntryId: entry2!.id,
      };

      const wrongWinner = await errorOf(
        prisma.match.create({ data: { ...base, matchNumber: 1, winnerEntryId: outsider!.id } }),
      );
      expect(wrongWinner.message).toContain('matches_winner_is_participant_check');

      const bracketWithoutRound = await errorOf(
        prisma.match.create({ data: { ...base, matchNumber: 2, round: null } }),
      );
      expect(bracketWithoutRound.message).toContain('matches_stage_check');

      await expect(
        prisma.match.create({
          data: {
            ...base,
            matchNumber: 3,
            status: 'COMPLETED',
            team1Score: 3,
            team2Score: 1,
            winnerEntryId: entry1!.id,
          },
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('social e feed', () => {
    it('amizade é guardada com o par ordenado', async () => {
      const [a, b] = [await createUser(), await createUser()];
      const [low, high] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];

      await expect(
        prisma.friendship.create({ data: { userAId: low, userBId: high } }),
      ).resolves.toBeDefined();
      const error = await errorOf(
        prisma.friendship.create({ data: { userAId: high, userBId: low } }),
      );
      expect(error.message).toContain('friendships_ordered_pair_check');
    });

    it('um voto por usuário por enquete, sempre numa opção da própria enquete', async () => {
      const author = await createUser();
      const voter = await createUser();
      const createPoll = () =>
        prisma.feedPost.create({
          data: {
            authorId: author.id,
            text: 'Qual o melhor mapa?',
            poll: {
              create: {
                endsAt: new Date(Date.now() + 3_600_000),
                options: {
                  create: [
                    { text: 'Crossport', order: 0 },
                    { text: 'Third Eye', order: 1 },
                  ],
                },
              },
            },
          },
          include: { poll: { include: { options: true } } },
        });
      const post = await createPoll();
      const otherPost = await createPoll();
      const [optionA, optionB] = post.poll!.options;

      await prisma.feedPollVote.create({
        data: { postId: post.id, userId: voter.id, optionId: optionA!.id },
      });
      const secondVote = await errorOf(
        prisma.feedPollVote.create({
          data: { postId: post.id, userId: voter.id, optionId: optionB!.id },
        }),
      );
      expect(secondVote.code).toBe('P2002');

      const optionFromOtherPoll = await errorOf(
        prisma.feedPollVote.create({
          data: { postId: otherPost.id, userId: voter.id, optionId: optionA!.id },
        }),
      );
      expect(optionFromOtherPoll.code).toBe('P2003');
    });

    it('post respeita o limite de 1000 caracteres', async () => {
      const author = await createUser();

      const error = await errorOf(
        prisma.feedPost.create({ data: { authorId: author.id, text: 'a'.repeat(1001) } }),
      );
      expect(error.message).toContain('feed_posts_text_check');
    });
  });
});
