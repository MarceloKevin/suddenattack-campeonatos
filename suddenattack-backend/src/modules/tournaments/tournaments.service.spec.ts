import '../../config/zod-locale';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { expectAppError } from '../teams/test-helpers';
import type { UploadsService } from '../uploads/uploads.service';
import { createTournamentSchema } from './dto/tournament.dto';
import {
  admin,
  auditedActions,
  createPrismaMock,
  player,
  resetPrismaMock,
  tournamentRow,
} from './test-helpers';
import { TournamentsService } from './tournaments.service';

const BANNER = 'http://s3/bucket/tournament_banner/admin-1/banner.png';

const createInput = (overrides: Record<string, unknown> = {}) =>
  createTournamentSchema.parse({
    name: 'Copa Sudden',
    startDate: '2026-11-05',
    endDate: '2026-11-06',
    maxTeams: 16,
    prizeTiers: [{ type: 'single', from: 1, to: 1, reward: 'R$ 500', points: 100 }],
    ...overrides,
  });

const entry = (id: string, seed: number, team: { name: string; tag: string } | null) => ({
  id,
  teamId: team ? `team-${id}` : null,
  seed,
  isMixTeam: !team,
  confirmed: true,
  registeredAt: new Date('2026-11-01T12:00:00.000Z'),
  team: team ? { id: `team-${id}`, ...team, logoUrl: null } : null,
  players: [],
  mixPlayers: [],
});

describe('TournamentsService', () => {
  const prisma = createPrismaMock();
  const uploads = { assertUsableUpload: jest.fn() };
  const service = new TournamentsService(
    prisma as unknown as PrismaService,
    uploads as unknown as UploadsService,
  );

  const givenTournament = (overrides: Record<string, unknown> = {}) =>
    prisma.tournament.findUnique.mockResolvedValue(tournamentRow(overrides));
  const updatedData = () =>
    (prisma.tournament.update.mock.calls[0] as [{ data: Record<string, unknown> }])[0].data;

  beforeEach(() => {
    resetPrismaMock(prisma);
    uploads.assertUsableUpload.mockReset();
    prisma.tournament.create.mockResolvedValue({ id: 't1' });
    prisma.gameMap.findMany.mockResolvedValue([
      { id: 'm1', active: true },
      { id: 'm2', active: true },
    ]);
  });

  describe('list', () => {
    beforeEach(() => prisma.tournament.findMany.mockResolvedValue([]));

    const where = () =>
      (prisma.tournament.findMany.mock.calls[0] as [{ where: Record<string, unknown> }])[0].where;

    it('esconde rascunhos de quem não é admin', async () => {
      await service.list({ cursor: undefined, limit: 20 }, player);
      expect(where().status).toEqual({ not: 'draft' });

      prisma.tournament.findMany.mockClear();
      await service.list({ cursor: undefined, limit: 20 }, admin);
      expect(where().status).toBeUndefined();
    });

    it('filtro status=draft sem ser admin devolve página vazia sem consultar', async () => {
      await expect(
        service.list({ cursor: undefined, limit: 20, status: 'draft' }),
      ).resolves.toEqual({
        items: [],
        nextCursor: null,
      });
      expect(prisma.tournament.findMany).not.toHaveBeenCalled();
    });

    it('busca por nome ou TAG e filtra pela estrutura', async () => {
      await service.list(
        { cursor: undefined, limit: 20, search: 'copa', structure: 'double_elim' },
        admin,
      );
      expect(where()).toEqual({
        status: undefined,
        structure: 'double_elim',
        OR: [
          { name: { contains: 'copa', mode: 'insensitive' } },
          { tag: { contains: 'copa', mode: 'insensitive' } },
        ],
      });
    });

    it('conta inscritos e confirmados (times ou jogadores do MIX)', async () => {
      prisma.tournament.findMany.mockResolvedValue([
        tournamentRow({ id: 't1' }),
        tournamentRow({ id: 't2', structure: 'mix_single_elim', maxTeams: 4, maxPlayers: 20 }),
      ]);
      prisma.tournamentTeamEntry.groupBy.mockResolvedValue([
        { tournamentId: 't1', confirmed: true, _count: { _all: 3 } },
        { tournamentId: 't1', confirmed: false, _count: { _all: 2 } },
      ]);
      prisma.tournamentPlayerEntry.groupBy.mockResolvedValue([
        { tournamentId: 't2', confirmed: false, _count: { _all: 7 } },
      ]);

      const page = await service.list({ cursor: undefined, limit: 20 });
      expect(page.items.map((t) => t.registrations)).toEqual([
        { registered: 5, confirmed: 3, limit: 16, unit: 'teams' },
        { registered: 7, confirmed: 0, limit: 20, unit: 'players' },
      ]);
    });
  });

  describe('getDetail', () => {
    it('404 para inexistente e para rascunho visto por não-admin', async () => {
      prisma.tournament.findUnique.mockResolvedValue(null);
      await expectAppError(service.getDetail('x'), 'TOURNAMENT_NOT_FOUND');

      givenTournament({ status: 'draft' });
      await expectAppError(service.getDetail('t1', player), 'TOURNAMENT_NOT_FOUND');
      await expect(service.getDetail('t1', admin)).resolves.toMatchObject({ status: 'draft' });
    });

    it('resolve formatos, premiação, classificação dos grupos e chave', async () => {
      const a = entry('e1', 1, { name: 'Alpha', tag: 'ALP' });
      const b = entry('e2', 2, { name: 'Bravo', tag: 'BRV' });
      const match = (id: string, stage: string, overrides: Record<string, unknown>) => ({
        id,
        matchNumber: id === 'g1' ? 1 : 2,
        stage,
        groupId: stage === 'GROUP' ? 'grp-a' : null,
        round: null,
        bracketSide: null,
        status: 'COMPLETED',
        format: 'MD1',
        team1EntryId: 'e1',
        team2EntryId: 'e2',
        team1Score: 13,
        team2Score: 7,
        winnerEntryId: 'e1',
        wo: false,
        isBye: false,
        scheduledAt: null,
        streamUrl: null,
        nextMatchId: null,
        nextMatchSlot: null,
        loserNextMatchId: null,
        loserNextMatchSlot: null,
        ...overrides,
      });
      givenTournament({
        structure: 'groups_double_elim',
        groupCount: 2,
        qualifyPerGroup: 1,
        finalFormat: 'MD5',
        winnersFinalFormat: 'MD1',
        prizeTiers: [
          { id: 'p1', type: 'single', fromPlace: 1, toPlace: 1, reward: 'R$ 500', points: 100 },
          { id: 'p2', type: 'range', fromPlace: 2, toPlace: 3, reward: '', points: 50 },
        ],
        entries: [a, b],
        groups: [
          { id: 'grp-a', name: 'Grupo A', order: 0, teams: [{ entryId: 'e1' }, { entryId: 'e2' }] },
        ],
        matches: [match('g1', 'GROUP', {}), match('b1', 'BRACKET', { team2EntryId: null })],
      });

      const detail = await service.getDetail('t1');
      expect(detail.phaseFormats).toEqual({
        groups: 'MD1',
        knockout: 'MD3',
        final: 'MD5',
        winnersFinal: 'MD1',
        losersFinal: 'MD5',
      });
      expect(detail.prizeTiers.map((t) => [t.label, t.prize])).toEqual([
        ['1º COLOCADO', 'R$ 500 + 100 pontos'],
        ['2º AO 3º COLOCADO', '50 pontos'],
      ]);
      expect(detail.podiumPrizes).toEqual({
        first: 'R$ 500 + 100 pontos',
        second: '50 pontos',
        third: '50 pontos',
      });
      expect(detail.groups[0]!.standings).toMatchObject([
        { position: 1, entry: { name: 'Alpha' }, points: 3, roundDiff: 6, qualifies: true },
        { position: 2, entry: { name: 'Bravo' }, points: 0, qualifies: false },
      ]);
      expect(detail.matches.map((m) => m.id)).toEqual(['g1']);
      expect(detail.bracket[0]).toMatchObject({ team1: { name: 'Alpha' }, team2: null });
      expect(detail.registrations).toEqual({
        registered: 2,
        confirmed: 2,
        limit: 16,
        unit: 'teams',
      });
    });

    it('times do MIX aparecem como "MIX #seed"', async () => {
      givenTournament({ structure: 'mix_single_elim', entries: [entry('e9', 3, null)] });
      const detail = await service.getDetail('t1');
      expect(detail.entries[0]).toMatchObject({ name: 'MIX #3', isMixTeam: true, team: null });
    });
  });

  describe('create', () => {
    beforeEach(() => givenTournament({ status: 'draft' }));
    const created = () =>
      (prisma.tournament.create.mock.calls[0] as [{ data: Record<string, unknown> }])[0].data;

    it('aplica padrões: TAG do nome, regras "Geral", todos os mapas ativos, datas de Brasília', async () => {
      await service.create(admin, createInput({ name: 'Copa São João 2026' }));
      expect(created()).toMatchObject({
        tag: 'COPASAOJ',
        status: 'draft',
        structure: 'single_elim',
        maxTeams: 16,
        maxPlayers: null,
        groupCount: null,
        qualifyPerGroup: null,
        knockoutFormat: 'MD3',
        winnersFinalFormat: null,
        losersFinalFormat: null,
        startDate: new Date('2026-11-05T03:00:00.000Z'),
        endDate: new Date('2026-11-07T02:59:59.999Z'),
        createdById: 'admin-1',
      });
      expect(prisma.tournamentRuleTopic.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ title: 'Geral', order: 0 })],
      });
      expect(prisma.tournamentMap.createMany).toHaveBeenCalledWith({
        data: [
          { tournamentId: 't1', mapId: 'm1', order: 0 },
          { tournamentId: 't1', mapId: 'm2', order: 1 },
        ],
      });
      expect(prisma.tournamentPrizeTier.createMany).toHaveBeenCalledWith({
        data: [
          {
            tournamentId: 't1',
            type: 'single',
            fromPlace: 1,
            toPlace: 1,
            reward: 'R$ 500',
            points: 100,
          },
        ],
      });
      expect(auditedActions(prisma)).toEqual(['tournament.created']);
    });

    it('MIX: maxTeams é calculado de maxPlayers e não pode ser enviado', async () => {
      await service.create(
        admin,
        createInput({ structure: 'mix_single_elim', maxTeams: undefined, maxPlayers: 23 }),
      );
      expect(created()).toMatchObject({ maxTeams: 4, maxPlayers: 23 });

      await expectAppError(
        service.create(admin, createInput({ structure: 'mix_single_elim', maxPlayers: 20 })),
        'TOURNAMENT_INVALID_SETTINGS',
        'Em torneios MIX informe maxPlayers; o número de times é calculado.',
      );
      await expectAppError(
        service.create(
          admin,
          createInput({ structure: 'mix_single_elim', maxTeams: undefined, maxPlayers: 9 }),
        ),
        'TOURNAMENT_INVALID_SETTINGS',
        'Informe o limite de jogadores do MIX (mínimo 10).',
      );
    });

    it('maxPlayers só em MIX; grupos só em estruturas com grupos', async () => {
      await expectAppError(
        service.create(admin, createInput({ maxPlayers: 20 })),
        'TOURNAMENT_INVALID_SETTINGS',
        'O limite de jogadores (maxPlayers) só vale para torneios MIX.',
      );
      await expectAppError(
        service.create(admin, createInput({ groupCount: 2 })),
        'TOURNAMENT_INVALID_SETTINGS',
        'Quantidade de grupos e classificados por grupo só valem em estruturas com fase de grupos.',
      );
      await expectAppError(
        service.create(admin, createInput({ maxTeams: undefined })),
        'TOURNAMENT_INVALID_SETTINGS',
        'Informe o número máximo de times.',
      );
      expect(prisma.tournament.create).not.toHaveBeenCalled();
    });

    it('grupos recebem os padrões 4/2 e dupla eliminação herda o formato da final', async () => {
      await service.create(
        admin,
        createInput({ structure: 'groups_double_elim', phaseFormats: { final: 'MD3' } }),
      );
      expect(created()).toMatchObject({
        groupCount: 4,
        qualifyPerGroup: 2,
        finalFormat: 'MD3',
        winnersFinalFormat: 'MD3',
        losersFinalFormat: 'MD3',
      });
    });

    it('valida banner e mapas', async () => {
      await service.create(admin, createInput({ bannerUrl: BANNER, mapIds: ['m2'] }));
      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(
        BANNER,
        'admin-1',
        'tournament_banner',
      );

      prisma.gameMap.findMany.mockResolvedValue([{ id: 'm2', active: false }]);
      await expectAppError(
        service.create(admin, createInput({ mapIds: ['m2'] })),
        'TOURNAMENT_MAP_UNAVAILABLE',
      );
    });
  });

  describe('update', () => {
    it('edita informações mesmo com o torneio em andamento', async () => {
      givenTournament({ status: 'active' });
      await service.update(admin, 't1', { name: 'Novo nome', description: null, maxTeams: 16 });
      expect(updatedData()).toMatchObject({ name: 'Novo nome', description: null, maxTeams: 16 });
      expect(auditedActions(prisma)).toEqual(['tournament.updated']);
    });

    it('estrutura e limites travam com o torneio em andamento ou com partidas', async () => {
      givenTournament({ status: 'active' });
      await expectAppError(service.update(admin, 't1', { maxTeams: 8 }), 'TOURNAMENT_LOCKED');

      givenTournament({ status: 'open' });
      prisma.match.count.mockResolvedValue(3);
      await expectAppError(
        service.update(admin, 't1', { phaseFormats: { final: 'MD3' } }),
        'TOURNAMENT_LOCKED',
      );
      expect(prisma.tournament.update).not.toHaveBeenCalled();
    });

    it('limite não fica abaixo dos confirmados', async () => {
      givenTournament();
      prisma.tournamentTeamEntry.count.mockResolvedValue(5);
      await expectAppError(
        service.update(admin, 't1', { maxTeams: 4 }),
        'TOURNAMENT_INVALID_SETTINGS',
        'O limite não pode ser menor que o número de inscrições já confirmadas (5).',
      );
    });

    it('não troca MIX ↔ times com inscrições', async () => {
      givenTournament();
      prisma.tournamentTeamEntry.count.mockResolvedValue(1);
      await expectAppError(
        service.update(admin, 't1', { structure: 'mix_single_elim', maxPlayers: 20 }),
        'TOURNAMENT_INVALID_SETTINGS',
        'Não é possível trocar entre MIX e torneio de times com inscrições já feitas.',
      );
    });

    it('sair dos grupos limpa grupos/classificados; entrar aplica os padrões', async () => {
      givenTournament({ structure: 'groups_single_elim', groupCount: 4, qualifyPerGroup: 2 });
      await service.update(admin, 't1', { structure: 'single_elim' });
      expect(updatedData()).toMatchObject({ groupCount: null, qualifyPerGroup: null });

      prisma.tournament.update.mockClear();
      givenTournament();
      await service.update(admin, 't1', { structure: 'groups_single_elim' });
      expect(updatedData()).toMatchObject({ groupCount: 4, qualifyPerGroup: 2 });
    });

    it('datas: término não pode ser antes do início', async () => {
      givenTournament();
      await expectAppError(
        service.update(admin, 't1', { endDate: '2026-11-01' }),
        'TOURNAMENT_INVALID_SETTINGS',
        'A data de término deve ser igual ou posterior à data de início.',
      );
    });

    it('banner só é revalidado quando muda', async () => {
      givenTournament({ bannerUrl: BANNER });
      await service.update(admin, 't1', { bannerUrl: BANNER });
      expect(uploads.assertUsableUpload).not.toHaveBeenCalled();

      await service.update(admin, 't1', { bannerUrl: `${BANNER}?v=2` });
      expect(uploads.assertUsableUpload).toHaveBeenCalledTimes(1);
    });
  });

  describe('prize tiers, regras e mapas', () => {
    const tiers = [
      { type: 'single' as const, fromPlace: 1, toPlace: 1, reward: 'R$ 1', points: 0 },
    ];

    it('substitui a premiação; bloqueado em torneio encerrado', async () => {
      givenTournament();
      await service.replacePrizeTiers(admin, 't1', tiers);
      expect(prisma.tournamentPrizeTier.deleteMany).toHaveBeenCalledWith({
        where: { tournamentId: 't1' },
      });
      expect(auditedActions(prisma)).toEqual(['tournament.prize_tiers_replaced']);

      givenTournament({ status: 'finished' });
      await expectAppError(
        service.replacePrizeTiers(admin, 't1', tiers),
        'TOURNAMENT_FINISHED_LOCKED',
      );
    });

    it('substitui as regras na ordem enviada', async () => {
      givenTournament();
      await service.replaceRules(admin, 't1', [
        { title: 'A', items: ['1'] },
        { title: 'B', items: ['2'] },
      ]);
      expect(prisma.tournamentRuleTopic.createMany).toHaveBeenCalledWith({
        data: [
          { tournamentId: 't1', title: 'A', items: ['1'], order: 0 },
          { tournamentId: 't1', title: 'B', items: ['2'], order: 1 },
        ],
      });
    });

    it('mapa desativado só continua se já estava no pool', async () => {
      givenTournament();
      prisma.gameMap.findMany.mockResolvedValue([
        { id: 'm1', active: true },
        { id: 'old', active: false },
      ]);
      prisma.tournamentMap.findMany.mockResolvedValue([{ mapId: 'old' }]);
      await service.replaceMaps(admin, 't1', ['old', 'm1']);
      expect(auditedActions(prisma)).toEqual(['tournament.maps_replaced']);

      prisma.tournamentMap.findMany.mockResolvedValue([]);
      await expectAppError(
        service.replaceMaps(admin, 't1', ['old', 'm1']),
        'TOURNAMENT_MAP_UNAVAILABLE',
      );
      await expectAppError(
        service.replaceMaps(admin, 't1', ['ghost']),
        'TOURNAMENT_MAP_UNAVAILABLE',
      );
    });
  });

  describe('changeStatus', () => {
    it('segue draft → open → active → finished', async () => {
      givenTournament({ status: 'draft' });
      await service.changeStatus(admin, 't1', 'open');
      expect(updatedData()).toEqual({ status: 'open' });
      const [[auditArg]] = prisma.auditLog.create.mock.calls as [[{ data: unknown }]];
      expect(auditArg.data).toMatchObject({
        action: 'tournament.status_changed',
        metadata: { from: 'draft', to: 'open' },
      });
    });

    it('recusa pular etapas e voltar de encerrado', async () => {
      givenTournament({ status: 'draft' });
      await expectAppError(
        service.changeStatus(admin, 't1', 'active'),
        'TOURNAMENT_INVALID_TRANSITION',
        'Não é possível mudar o status de "Rascunho" para "Em andamento".',
      );
      givenTournament({ status: 'finished' });
      await expectAppError(
        service.changeStatus(admin, 't1', 'active'),
        'TOURNAMENT_INVALID_TRANSITION',
      );
    });

    it('mesmo status é idempotente', async () => {
      givenTournament({ status: 'open' });
      await service.changeStatus(admin, 't1', 'open');
      expect(prisma.tournament.update).not.toHaveBeenCalled();
    });

    it('voltar para rascunho só sem inscrições', async () => {
      givenTournament({ status: 'open' });
      prisma.tournamentPlayerEntry.count.mockResolvedValue(1);
      await expectAppError(
        service.changeStatus(admin, 't1', 'draft'),
        'TOURNAMENT_HAS_REGISTRATIONS',
      );
    });

    it('iniciar exige 2 times confirmados (ou 10 jogadores no MIX)', async () => {
      givenTournament({ status: 'open' });
      prisma.tournamentTeamEntry.count.mockResolvedValue(1);
      await expectAppError(
        service.changeStatus(admin, 't1', 'active'),
        'TOURNAMENT_NOT_ENOUGH_TEAMS',
      );

      givenTournament({ status: 'open', structure: 'mix_single_elim', maxPlayers: 20 });
      prisma.tournamentPlayerEntry.count.mockResolvedValue(9);
      await expectAppError(
        service.changeStatus(admin, 't1', 'active'),
        'TOURNAMENT_NOT_ENOUGH_PLAYERS',
      );

      prisma.tournamentPlayerEntry.count.mockResolvedValue(10);
      await service.changeStatus(admin, 't1', 'active');
      expect(updatedData()).toEqual({ status: 'active' });
    });
  });

  describe('delete', () => {
    it('exclui rascunho/aberto sem partidas', async () => {
      givenTournament({ status: 'open' });
      await service.delete(admin, 't1');
      expect(prisma.tournament.delete).toHaveBeenCalledWith({ where: { id: 't1' } });
      expect(auditedActions(prisma)).toEqual(['tournament.deleted']);
    });

    it('recusa torneio em andamento ou com partidas', async () => {
      givenTournament({ status: 'active' });
      await expectAppError(service.delete(admin, 't1'), 'TOURNAMENT_NOT_DELETABLE');

      givenTournament({ status: 'open' });
      prisma.match.count.mockResolvedValue(1);
      await expectAppError(service.delete(admin, 't1'), 'TOURNAMENT_NOT_DELETABLE');
      expect(prisma.tournament.delete).not.toHaveBeenCalled();
    });

    it('404 para torneio inexistente', async () => {
      prisma.tournament.findUnique.mockResolvedValue(null);
      await expectAppError(service.delete(admin, 'x'), 'TOURNAMENT_NOT_FOUND');
    });
  });
});
