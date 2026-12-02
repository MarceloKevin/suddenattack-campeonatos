import { seededRandom } from '../../common/random/seeded-rng';
import { drawMixTeams } from '../tournament-engine/domain/mix-draw';
import { expectAppError } from '../teams/test-helpers';
import {
  admin,
  auditCalls,
  createPrismaMock,
  createServices,
  entryRow,
  mixTournament,
  NOW,
  playerEntryRow,
  resetPrismaMock,
  SEED,
  tournamentRow,
  user,
} from './test-helpers';

const player = user('p1');
const approvedIds = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);

describe('MixEntriesService', () => {
  const prisma = createPrismaMock();
  const { mixEntries } = createServices(prisma);
  const givenTournament = (overrides: Record<string, unknown> = {}) =>
    prisma.tournament.findUnique.mockResolvedValue(mixTournament(overrides));

  beforeEach(() => {
    resetPrismaMock(prisma);
    givenTournament();
    prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(null);
    prisma.tournamentPlayerEntry.create.mockResolvedValue(playerEntryRow());
  });

  describe('register', () => {
    it('cria inscrição pendente do próprio usuário', async () => {
      await expect(mixEntries.register(player, 't1')).resolves.toMatchObject({
        user: { id: 'p1' },
        confirmed: false,
        mixTeamEntryId: null,
      });
      expect(prisma.tournamentPlayerEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { tournamentId: 't1', userId: 'p1', registeredAt: NOW } }),
      );
      expect(prisma.$queryRaw).toHaveBeenCalled();
    });

    it('torneio de times, fechado ou já inscrito', async () => {
      prisma.tournament.findUnique.mockResolvedValue(tournamentRow());
      await expectAppError(
        mixEntries.register(player, 't1'),
        'TOURNAMENT_NOT_MIX',
        'Este torneio aceita apenas inscrições de times.',
      );

      givenTournament({ status: 'active' });
      await expectAppError(mixEntries.register(player, 't1'), 'TOURNAMENT_REGISTRATION_CLOSED');

      givenTournament();
      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue({ userId: 'p1' });
      await expectAppError(
        mixEntries.register(player, 't1'),
        'MIX_ALREADY_REGISTERED',
        'Você já está inscrito neste MIX.',
      );
    });

    it('limite de aprovados: maxPlayers ou maxTeams × 5', async () => {
      prisma.tournamentPlayerEntry.count.mockResolvedValue(20);
      await expectAppError(
        mixEntries.register(player, 't1'),
        'MIX_PLAYERS_LIMIT',
        'O MIX já atingiu o limite de jogadores.',
      );

      givenTournament({ maxPlayers: null, maxTeams: 2 });
      prisma.tournamentPlayerEntry.count.mockResolvedValue(10);
      await expectAppError(mixEntries.register(player, 't1'), 'MIX_PLAYERS_LIMIT');
      prisma.tournamentPlayerEntry.count.mockResolvedValue(9);
      await mixEntries.register(player, 't1');
      expect(prisma.tournamentPlayerEntry.count).toHaveBeenCalledWith({
        where: { tournamentId: 't1', confirmed: true },
      });
    });
  });

  describe('cancel', () => {
    it('sai do MIX antes do sorteio', async () => {
      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue({ mixTeamEntryId: null });
      await mixEntries.cancel(player, 't1');
      expect(prisma.tournamentPlayerEntry.delete).toHaveBeenCalledWith({
        where: { tournamentId_userId: { tournamentId: 't1', userId: 'p1' } },
      });
    });

    it('bloqueia depois de sorteado, sem inscrição, com torneio iniciado ou fora do MIX', async () => {
      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue({ mixTeamEntryId: 'mix-1' });
      await expectAppError(
        mixEntries.cancel(player, 't1'),
        'MIX_ALREADY_DRAWN',
        'Os times já foram sorteados. Fale com um admin para sair do MIX.',
      );

      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(null);
      await expectAppError(mixEntries.cancel(player, 't1'), 'MIX_NOT_REGISTERED');

      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue({ mixTeamEntryId: null });
      givenTournament({ status: 'active' });
      await expectAppError(mixEntries.cancel(player, 't1'), 'REGISTRATION_LOCKED');

      prisma.tournament.findUnique.mockResolvedValue(tournamentRow());
      await expectAppError(mixEntries.cancel(player, 't1'), 'TOURNAMENT_NOT_MIX');
      expect(prisma.tournamentPlayerEntry.delete).not.toHaveBeenCalled();
    });
  });

  describe('update (admin)', () => {
    it('aprova dentro do limite e audita', async () => {
      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(playerEntryRow());
      prisma.tournamentPlayerEntry.update.mockResolvedValue(playerEntryRow({ confirmed: true }));
      prisma.tournamentPlayerEntry.count.mockResolvedValue(19);

      await expect(mixEntries.update(admin, 't1', 'p1', true)).resolves.toMatchObject({
        confirmed: true,
      });
      expect(prisma.tournamentPlayerEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { confirmed: true } }),
      );
      expect(auditCalls(prisma)).toEqual([
        expect.objectContaining({
          action: 'tournament_player.approved',
          entityId: 't1:p1',
          metadata: { tournamentId: 't1', userId: 'p1' },
        }),
      ]);
    });

    it('aprovar além do limite do MIX é erro (mensagem do MixPlayersPanel)', async () => {
      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(playerEntryRow());
      prisma.tournamentPlayerEntry.count.mockResolvedValue(20);
      await expectAppError(
        mixEntries.update(admin, 't1', 'p1', true),
        'MIX_APPROVED_LIMIT',
        'Limite de 20 jogadores aprovados atingido.',
      );
    });

    it('desaprovar tira o jogador do time sorteado', async () => {
      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(
        playerEntryRow({ confirmed: true, mixTeamEntryId: 'mix-1' }),
      );
      prisma.tournamentPlayerEntry.update.mockResolvedValue(playerEntryRow());
      await mixEntries.update(admin, 't1', 'p1', false);
      expect(prisma.tournamentPlayerEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { confirmed: false, mixTeamEntryId: null } }),
      );
      expect(auditCalls(prisma)[0]).toMatchObject({
        action: 'tournament_player.unapproved',
        metadata: { removedFromTeam: 'mix-1' },
      });
    });

    it('mesmo estado é no-op; inexistente → 404; torneio iniciado → travado', async () => {
      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(
        playerEntryRow({ confirmed: true }),
      );
      await mixEntries.update(admin, 't1', 'p1', true);
      expect(prisma.tournamentPlayerEntry.update).not.toHaveBeenCalled();

      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(null);
      await expectAppError(mixEntries.update(admin, 't1', 'x', true), 'MIX_PLAYER_NOT_FOUND');

      prisma.tournamentPlayerEntry.findUnique.mockResolvedValue(playerEntryRow());
      givenTournament({ status: 'finished' });
      await expectAppError(mixEntries.update(admin, 't1', 'p1', true), 'REGISTRATION_LOCKED');
    });
  });

  describe('draw', () => {
    const givenApproved = (n: number) =>
      prisma.tournamentPlayerEntry.findMany.mockResolvedValue(
        approvedIds(n).map((userId) => ({ userId })),
      );

    beforeEach(() => {
      let created = 0;
      prisma.tournamentTeamEntry.create.mockImplementation(() => {
        created += 1;
        return Promise.resolve({ id: `mix-${created}` });
      });
    });

    it('sorteia com a semente do CSPRNG, recria os times e audita a semente', async () => {
      givenApproved(12);
      prisma.tournamentTeamEntry.findMany.mockResolvedValue([
        entryRow({
          id: 'mix-1',
          teamId: null,
          team: null,
          isMixTeam: true,
          seed: 1,
          confirmed: true,
        }),
        entryRow({
          id: 'mix-2',
          teamId: null,
          team: null,
          isMixTeam: true,
          seed: 2,
          confirmed: true,
        }),
      ]);
      const expected = drawMixTeams(approvedIds(12), seededRandom(SEED));
      prisma.user.findMany.mockResolvedValue(
        expected.leftOut.map((id) => ({ id, nickname: id, name: id, avatarUrl: null })),
      );

      const result = await mixEntries.draw(admin, 't1');

      expect(prisma.tournamentPlayerEntry.findMany).toHaveBeenCalledWith({
        where: { tournamentId: 't1', confirmed: true },
        orderBy: [{ registeredAt: 'asc' }, { userId: 'asc' }],
        select: { userId: true },
      });
      // Chave anterior e times MIX antigos saem antes do novo sorteio.
      expect(prisma.match.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: 't1' } });
      expect(prisma.tournamentGroup.deleteMany).toHaveBeenCalledWith({
        where: { tournamentId: 't1' },
      });
      expect(prisma.tournament.update).toHaveBeenCalledWith({
        where: { id: 't1' },
        data: { championEntryId: null },
      });
      expect(prisma.tournamentPlayerEntry.updateMany).toHaveBeenNthCalledWith(1, {
        where: { tournamentId: 't1' },
        data: { mixTeamEntryId: null },
      });
      expect(prisma.tournamentTeamEntry.deleteMany).toHaveBeenCalledWith({
        where: { tournamentId: 't1', isMixTeam: true },
      });

      expect(prisma.tournamentTeamEntry.create.mock.calls).toEqual([
        [
          {
            data: {
              tournamentId: 't1',
              teamId: null,
              isMixTeam: true,
              seed: 1,
              confirmed: true,
              registeredAt: NOW,
            },
            select: { id: true },
          },
        ],
        [expect.objectContaining({ data: expect.objectContaining({ seed: 2 }) as unknown })],
      ]);
      expect(prisma.tournamentPlayerEntry.updateMany).toHaveBeenNthCalledWith(2, {
        where: { tournamentId: 't1', userId: { in: expected.teams[0] } },
        data: { mixTeamEntryId: 'mix-1' },
      });
      expect(prisma.tournamentPlayerEntry.updateMany).toHaveBeenNthCalledWith(3, {
        where: { tournamentId: 't1', userId: { in: expected.teams[1] } },
        data: { mixTeamEntryId: 'mix-2' },
      });

      expect(auditCalls(prisma)).toEqual([
        {
          actorId: 'admin-1',
          action: 'tournament.mix_drawn',
          entity: 'Tournament',
          entityId: 't1',
          metadata: {
            seed: SEED,
            algorithm: 'sha256-ctr+fisher-yates',
            players: approvedIds(12),
            teams: expected.teams,
            leftOut: expected.leftOut,
          },
        },
      ]);
      expect(result).toMatchObject({ teamCount: 2, leftOut: 2, seed: SEED });
      expect(result.leftOutPlayers.map((u) => u.id)).toEqual(expected.leftOut);
      expect(result.teams.map((t) => t.name)).toEqual(['MIX #1', 'MIX #2']);
    });

    it('exige 10 aprovados', async () => {
      givenApproved(9);
      await expectAppError(
        mixEntries.draw(admin, 't1'),
        'MIX_NOT_ENOUGH_PLAYERS',
        'São necessários ao menos 10 jogadores aprovados para sortear 2 times.',
      );
      expect(prisma.match.deleteMany).not.toHaveBeenCalled();
    });

    it('não sorteia fora do MIX, em torneio encerrado ou com partidas jogadas', async () => {
      givenApproved(10);
      prisma.tournament.findUnique.mockResolvedValue(tournamentRow());
      await expectAppError(
        mixEntries.draw(admin, 't1'),
        'MIX_DRAW_NOT_MIX',
        'O sorteio de times é exclusivo de torneios MIX.',
      );

      givenTournament({ status: 'finished' });
      await expectAppError(mixEntries.draw(admin, 't1'), 'REGISTRATION_LOCKED');

      givenTournament({ status: 'active' });
      prisma.match.count.mockResolvedValue(1);
      await expectAppError(mixEntries.draw(admin, 't1'), 'MIX_DRAW_LOCKED');
      expect(prisma.match.count).toHaveBeenCalledWith({
        where: { tournamentId: 't1', isBye: false, status: { in: ['LIVE', 'COMPLETED'] } },
      });

      prisma.tournament.findUnique.mockResolvedValue(null);
      await expectAppError(mixEntries.draw(admin, 't1'), 'TOURNAMENT_NOT_FOUND');
      expect(prisma.tournamentTeamEntry.create).not.toHaveBeenCalled();
    });
  });
});
