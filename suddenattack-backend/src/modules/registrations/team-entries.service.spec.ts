import { expectAppError } from '../teams/test-helpers';
import {
  admin,
  auditCalls,
  captain,
  createPrismaMock,
  createServices,
  entryRow,
  mixTournament,
  NOW,
  resetPrismaMock,
  tournamentRow,
  user,
} from './test-helpers';

const LINEUP = ['cap', 'p2', 'p3', 'p4', 'p5'];
const RESERVES = ['p6', 'p7'];
const roster = (lineup = LINEUP, reserves = RESERVES) => ({
  lineupPlayerIds: lineup,
  reservePlayerIds: reserves,
});

describe('TeamEntriesService', () => {
  const prisma = createPrismaMock();
  const { teamEntries } = createServices(prisma);

  const givenTournament = (overrides: Record<string, unknown> = {}) =>
    prisma.tournament.findUnique.mockResolvedValue(tournamentRow(overrides));
  const givenCaptain = (captainId = 'cap') => {
    prisma.teamMembership.findFirst.mockResolvedValue({ id: 'm1', teamId: 'team-1' });
    prisma.team.findFirst.mockResolvedValue({
      id: 'team-1',
      name: 'Frost',
      captainId,
      maxMembers: 10,
    });
  };

  beforeEach(() => {
    resetPrismaMock(prisma);
    givenTournament();
    givenCaptain();
    prisma.teamMembership.count.mockResolvedValue(7);
    prisma.tournamentTeamEntry.findUnique.mockResolvedValue(null);
    prisma.tournamentTeamEntry.create.mockResolvedValue({ id: 'e1' });
  });

  describe('register', () => {
    it('inscreve o time sem confirmação, com a escalação e trava do torneio', async () => {
      const result = await teamEntries.register(captain, 't1', roster());

      expect(result.created).toBe(true);
      expect(result.entry).toMatchObject({ entryId: 'e1', name: 'Frost', confirmed: false });
      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(prisma.tournamentTeamEntry.create).toHaveBeenCalledWith({
        data: { tournamentId: 't1', teamId: 'team-1', registeredAt: NOW },
        select: { id: true },
      });
      expect(prisma.tournamentEntryPlayer.createMany).toHaveBeenCalledWith({
        data: [
          ...LINEUP.map((userId) => ({
            entryId: 'e1',
            tournamentId: 't1',
            userId,
            slot: 'LINEUP',
          })),
          ...RESERVES.map((userId) => ({
            entryId: 'e1',
            tournamentId: 't1',
            userId,
            slot: 'RESERVA',
          })),
        ],
      });
      expect(auditCalls(prisma).map((a) => a.action)).toEqual(['tournament_entry.registered']);
    });

    it('já inscrito: substitui a escalação sem checar o limite de times', async () => {
      prisma.tournamentTeamEntry.findUnique.mockResolvedValue({ id: 'e1' });
      prisma.tournamentTeamEntry.count.mockResolvedValue(16);
      prisma.teamMembership.count.mockResolvedValue(5);

      const result = await teamEntries.register(captain, 't1', roster(LINEUP, []));

      expect(result.created).toBe(false);
      expect(prisma.tournamentTeamEntry.create).not.toHaveBeenCalled();
      expect(prisma.tournamentEntryPlayer.deleteMany).toHaveBeenCalledWith({
        where: { entryId: 'e1' },
      });
      expect(prisma.tournamentEntryPlayer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tournamentId: 't1', userId: { in: LINEUP }, entryId: { not: 'e1' } },
        }),
      );
      expect(auditCalls(prisma).map((a) => a.action)).toEqual(['tournament_entry.lineup_updated']);
    });

    it('torneio inexistente ou rascunho (para não-admin) → 404', async () => {
      prisma.tournament.findUnique.mockResolvedValue(null);
      await expectAppError(teamEntries.register(captain, 'x', roster()), 'TOURNAMENT_NOT_FOUND');
      givenTournament({ status: 'draft' });
      await expectAppError(teamEntries.register(captain, 't1', roster()), 'TOURNAMENT_NOT_FOUND');
    });

    it('MIX e inscrições fechadas', async () => {
      prisma.tournament.findUnique.mockResolvedValue(mixTournament());
      await expectAppError(
        teamEntries.register(captain, 't1', roster()),
        'TOURNAMENT_IS_MIX',
        'Este torneio é MIX: a inscrição é individual, por jogador.',
      );
      for (const status of ['active', 'finished']) {
        givenTournament({ status });
        await expectAppError(
          teamEntries.register(captain, 't1', roster()),
          'TOURNAMENT_REGISTRATION_CLOSED',
          'As inscrições deste torneio não estão abertas.',
        );
      }
      givenTournament({ status: 'draft' });
      await expectAppError(
        teamEntries.register(user('cap', 'admin'), 't1', roster()),
        'TOURNAMENT_REGISTRATION_CLOSED',
      );
    });

    it('exige time e capitania', async () => {
      prisma.teamMembership.findFirst.mockResolvedValue(null);
      await expectAppError(
        teamEntries.register(captain, 't1', roster()),
        'REGISTRATION_REQUIRES_TEAM',
        'Você precisa estar em um time para se inscrever.',
      );

      givenCaptain('outro');
      await expectAppError(
        teamEntries.register(captain, 't1', roster()),
        'TEAM_CAPTAIN_REQUIRED',
        'Apenas o capitão pode inscrever o time em torneios.',
      );
      expect(prisma.tournamentTeamEntry.create).not.toHaveBeenCalled();
    });

    it.each([
      [roster(LINEUP.slice(0, 4)), 'REGISTRATION_LINEUP_SIZE'],
      [roster(LINEUP, ['p6', 'p7', 'p8']), 'REGISTRATION_RESERVES_LIMIT'],
      [roster(LINEUP, ['p2']), 'REGISTRATION_DUPLICATE_PLAYER'],
    ])('escalação inválida → %s', async (input, code) => {
      await expectAppError(teamEntries.register(captain, 't1', input), code);
      expect(prisma.tournamentEntryPlayer.createMany).not.toHaveBeenCalled();
    });

    it('todos precisam ser membros ativos do time', async () => {
      prisma.teamMembership.count.mockResolvedValue(6);
      await expectAppError(
        teamEntries.register(captain, 't1', roster()),
        'REGISTRATION_INVALID_PLAYERS',
        'Há jogadores inválidos na escalação.',
      );
      expect(prisma.teamMembership.count).toHaveBeenCalledWith({
        where: { teamId: 'team-1', leftAt: null, userId: { in: [...LINEUP, ...RESERVES] } },
      });
    });

    it('jogador já escalado por outro time do mesmo torneio', async () => {
      prisma.tournamentEntryPlayer.findFirst.mockResolvedValue({ user: { nickname: 'SNIPER' } });
      await expectAppError(
        teamEntries.register(captain, 't1', roster()),
        'REGISTRATION_PLAYER_IN_OTHER_ENTRY',
        'SNIPER já está escalado por outro time neste torneio.',
      );
    });

    it('nova inscrição bloqueada quando os confirmados já preenchem maxTeams', async () => {
      prisma.tournamentTeamEntry.count.mockResolvedValue(16);
      await expectAppError(
        teamEntries.register(captain, 't1', roster()),
        'TOURNAMENT_TEAMS_LIMIT',
        'O torneio já atingiu o limite de times.',
      );
      expect(prisma.tournamentTeamEntry.count).toHaveBeenCalledWith({
        where: { tournamentId: 't1', isMixTeam: false, confirmed: true },
      });
    });
  });

  describe('withdraw', () => {
    beforeEach(() => prisma.tournamentTeamEntry.findUnique.mockResolvedValue(entryRow()));

    it('capitão retira a inscrição pendente', async () => {
      await teamEntries.withdraw(captain, 't1');
      expect(prisma.tournamentTeamEntry.delete).toHaveBeenCalledWith({ where: { id: 'e1' } });
      expect(auditCalls(prisma).map((a) => a.action)).toEqual(['tournament_entry.withdrawn']);
    });

    it('inscrição confirmada não pode ser retirada pelo capitão', async () => {
      prisma.tournamentTeamEntry.findUnique.mockResolvedValue(entryRow({ confirmed: true }));
      await expectAppError(teamEntries.withdraw(captain, 't1'), 'REGISTRATION_ALREADY_CONFIRMED');
      expect(prisma.tournamentTeamEntry.delete).not.toHaveBeenCalled();
    });

    it('time não inscrito, não capitão, torneio fechado ou MIX', async () => {
      prisma.tournamentTeamEntry.findUnique.mockResolvedValue(null);
      await expectAppError(teamEntries.withdraw(captain, 't1'), 'REGISTRATION_NOT_FOUND');

      givenCaptain('outro');
      await expectAppError(
        teamEntries.withdraw(captain, 't1'),
        'TEAM_CAPTAIN_REQUIRED',
        'Apenas o capitão pode cancelar a inscrição do time.',
      );

      givenTournament({ status: 'active' });
      await expectAppError(teamEntries.withdraw(captain, 't1'), 'TOURNAMENT_REGISTRATION_CLOSED');

      prisma.tournament.findUnique.mockResolvedValue(mixTournament());
      await expectAppError(teamEntries.withdraw(captain, 't1'), 'TOURNAMENT_IS_MIX');
    });
  });

  describe('update (admin)', () => {
    beforeEach(() => prisma.tournamentTeamEntry.findFirst.mockResolvedValue(entryRow()));

    it('confirma dentro do limite e audita', async () => {
      prisma.tournamentTeamEntry.count.mockResolvedValue(15);
      await teamEntries.update(admin, 't1', 'e1', { confirmed: true });
      expect(prisma.tournamentTeamEntry.update).toHaveBeenCalledWith({
        where: { id: 'e1' },
        data: { confirmed: true },
      });
      expect(auditCalls(prisma)).toEqual([
        expect.objectContaining({
          action: 'tournament_entry.confirmed',
          metadata: { tournamentId: 't1', confirmed: true },
        }),
      ]);
    });

    it('confirmar além de maxTeams é erro', async () => {
      prisma.tournamentTeamEntry.count.mockResolvedValue(16);
      await expectAppError(
        teamEntries.update(admin, 't1', 'e1', { confirmed: true }),
        'TOURNAMENT_TEAMS_LIMIT',
      );
    });

    it('desconfirma, mas não se o time já está na tabela gerada', async () => {
      prisma.tournamentTeamEntry.findFirst.mockResolvedValue(entryRow({ confirmed: true }));
      await teamEntries.update(admin, 't1', 'e1', { confirmed: false });
      expect(auditCalls(prisma).map((a) => a.action)).toEqual(['tournament_entry.unconfirmed']);

      prisma.match.count.mockResolvedValue(1);
      await expectAppError(
        teamEntries.update(admin, 't1', 'e1', { confirmed: false }),
        'REGISTRATION_IN_BRACKET',
      );
      prisma.match.count.mockResolvedValue(0);
      prisma.tournamentGroupTeam.count.mockResolvedValue(1);
      await expectAppError(
        teamEntries.update(admin, 't1', 'e1', { confirmed: false }),
        'REGISTRATION_IN_BRACKET',
      );
    });

    it('seed única por torneio; null limpa', async () => {
      prisma.tournamentTeamEntry.findFirst
        .mockResolvedValueOnce(entryRow())
        .mockResolvedValueOnce({ id: 'e2' });
      await expectAppError(
        teamEntries.update(admin, 't1', 'e1', { seed: 3 }),
        'REGISTRATION_SEED_TAKEN',
        'A seed 3 já está em uso neste torneio.',
      );

      prisma.tournamentTeamEntry.findFirst.mockReset();
      prisma.tournamentTeamEntry.findFirst
        .mockResolvedValueOnce(entryRow({ seed: 3 }))
        .mockResolvedValueOnce(null);
      await teamEntries.update(admin, 't1', 'e1', { seed: 1 });
      expect(auditCalls(prisma)).toEqual([
        expect.objectContaining({
          action: 'tournament_entry.updated',
          metadata: { tournamentId: 't1', seed: 1 },
        }),
      ]);

      prisma.tournamentTeamEntry.findFirst.mockResolvedValue(entryRow({ seed: 3 }));
      await teamEntries.update(admin, 't1', 'e1', { seed: null });
      expect(prisma.tournamentTeamEntry.update).toHaveBeenLastCalledWith({
        where: { id: 'e1' },
        data: { seed: null },
      });
    });

    it('time sorteado do MIX não é confirmado manualmente (seed pode mudar)', async () => {
      prisma.tournamentTeamEntry.findFirst.mockResolvedValue(
        entryRow({ isMixTeam: true, teamId: null, confirmed: true, seed: 1 }),
      );
      await expectAppError(
        teamEntries.update(admin, 't1', 'e1', { confirmed: false }),
        'REGISTRATION_MIX_TEAM',
      );
      prisma.tournamentTeamEntry.findFirst
        .mockResolvedValueOnce(
          entryRow({ isMixTeam: true, teamId: null, confirmed: true, seed: 1 }),
        )
        .mockResolvedValueOnce(null);
      await teamEntries.update(admin, 't1', 'e1', { seed: 2 });
      expect(prisma.tournamentTeamEntry.update).toHaveBeenCalledWith({
        where: { id: 'e1' },
        data: { seed: 2 },
      });
    });

    it('sem mudança não grava nada', async () => {
      await teamEntries.update(admin, 't1', 'e1', { confirmed: false, seed: null });
      expect(prisma.tournamentTeamEntry.update).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('inscrição de outro torneio → 404; torneio iniciado → travado', async () => {
      prisma.tournamentTeamEntry.findFirst.mockResolvedValue(null);
      await expectAppError(
        teamEntries.update(admin, 't1', 'e9', { confirmed: true }),
        'REGISTRATION_ENTRY_NOT_FOUND',
      );
      expect(prisma.tournamentTeamEntry.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'e9', tournamentId: 't1' } }),
      );

      prisma.tournamentTeamEntry.findFirst.mockResolvedValue(entryRow());
      givenTournament({ status: 'active' });
      await expectAppError(
        teamEntries.update(admin, 't1', 'e1', { confirmed: true }),
        'REGISTRATION_LOCKED',
      );
    });
  });
});
