import type { AuthUser } from '../../common/auth/auth-user';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { encodeCursor } from '../../common/pagination/pagination';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import type { UploadsService } from '../uploads/uploads.service';
import { UsersService } from './users.service';

const NOW = new Date('2026-10-31T22:00:00.000Z');

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  name: 'Marcelo Kevin',
  nickname: 'KEVUZIN',
  knownAs: 'o sniper',
  accountId: '123',
  customUrl: 'kevuzin',
  description: null,
  email: 'kevin@test.local',
  passwordHash: 'hash',
  avatarUrl: 'https://cdn/a.png',
  bannerUrl: null,
  socialLinks: { instagram: 'kevuzin' },
  inGameRole: 'SNA',
  userType: 'player',
  accountActive: true,
  status: 'online',
  kdRatio: new Prisma.Decimal('1.84'),
  headshots: 432,
  mvps: 18,
  createdAt: NOW,
  updatedAt: NOW,
  teamMemberships: [
    {
      role: 'CAPITAO',
      rosterSlot: 'LINEUP',
      team: { id: 'team-1', name: 'teamfrost', tag: 'FROST', logoUrl: null, captainId: 'user-1' },
    },
  ],
  ...overrides,
});

const viewer = (userType: AuthUser['userType']): AuthUser => ({
  id: 'viewer',
  sessionId: 's',
  nickname: 'VIEWER',
  userType,
});

async function expectAppError(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppException);
  expect((error as AppException).code).toBe(code);
}

describe('UsersService', () => {
  const prisma = {
    user: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    tournamentEntryPlayer: { findMany: jest.fn() },
    tournamentPlayerEntry: { findMany: jest.fn() },
    tournamentResult: { findMany: jest.fn() },
    match: { count: jest.fn(), findMany: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  const uploads = { assertUsableUpload: jest.fn() };
  const service = new UsersService(
    prisma as unknown as PrismaService,
    uploads as unknown as UploadsService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    prisma.tournamentEntryPlayer.findMany.mockResolvedValue([
      { entryId: 'e-1' },
      { entryId: 'e-2' },
    ]);
    prisma.tournamentPlayerEntry.findMany.mockResolvedValue([{ mixTeamEntryId: 'e-mix' }]);
    prisma.match.count.mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    prisma.match.findMany.mockResolvedValue([]);
    prisma.tournamentResult.findMany.mockResolvedValue([]);
  });

  describe('getProfile', () => {
    it('busca por ID e devolve o perfil público sem e-mail', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(userRow());

      const profile = await service.getProfile('user-1');

      expect(profile).not.toHaveProperty('email');
      expect(profile).not.toHaveProperty('accountActive');
      expect(profile).toMatchObject({
        id: 'user-1',
        accountId: '123',
        socialLinks: { instagram: 'kevuzin' },
        team: { id: 'team-1', role: 'CAPITAO', isCaptain: true },
        stats: {
          matches: 3,
          wins: 2,
          losses: 1,
          winRate: 66.7,
          kdRatio: 1.84,
          headshots: 432,
          mvps: 18,
        },
        recentMatches: [],
        achievements: [],
      });
      expect(profile.titlesByFormat).toHaveLength(5);
    });

    it('cai para a URL personalizada (sem diferenciar maiúsculas)', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(userRow());

      await service.getProfile('KevuZin');

      expect(prisma.user.findUnique).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { customUrl: 'kevuzin' } }),
      );
    });

    it('conta como partidas do jogador as inscrições escaladas e o time MIX sorteado', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(userRow());

      await service.getProfile('user-1');

      const played = {
        status: 'COMPLETED',
        isBye: false,
        OR: [
          { team1EntryId: { in: ['e-1', 'e-2', 'e-mix'] } },
          { team2EntryId: { in: ['e-1', 'e-2', 'e-mix'] } },
        ],
      };
      expect(prisma.match.count).toHaveBeenNthCalledWith(1, { where: played });
      expect(prisma.match.count).toHaveBeenNthCalledWith(2, {
        where: { ...played, winnerEntryId: { in: ['e-1', 'e-2', 'e-mix'] } },
      });
      expect(prisma.match.count).toHaveBeenNthCalledWith(3, {
        where: { ...played, winnerEntryId: { not: null, notIn: ['e-1', 'e-2', 'e-mix'] } },
      });
    });

    it('jogador sem inscrições tem estatísticas zeradas sem consultar partidas', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(userRow());
      prisma.tournamentEntryPlayer.findMany.mockResolvedValue([]);
      prisma.tournamentPlayerEntry.findMany.mockResolvedValue([]);

      const profile = await service.getProfile('user-1');

      expect(profile.stats).toMatchObject({ matches: 0, wins: 0, losses: 0, winRate: 0 });
      expect(prisma.match.count).not.toHaveBeenCalled();
    });

    it('agrupa títulos por estrutura do torneio', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(userRow());
      prisma.tournamentResult.findMany
        .mockResolvedValueOnce([
          { tournament: { structure: 'single_elim' } },
          { tournament: { structure: 'single_elim' } },
          { tournament: { structure: 'mix_single_elim' } },
        ])
        .mockResolvedValueOnce([]);

      const profile = await service.getProfile('user-1');

      expect(profile.titlesByFormat.find((t) => t.structure === 'single_elim')?.count).toBe(2);
      expect(profile.titlesByFormat.find((t) => t.structure === 'mix_single_elim')?.count).toBe(1);
    });

    it('jogador inexistente', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expectAppError(service.getProfile('nao-existe'), 'USER_NOT_FOUND');
    });

    it('conta desativada só aparece para admin', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow({ accountActive: false }));

      await expectAppError(service.getProfile('user-1'), 'USER_NOT_FOUND');
      await expectAppError(service.getProfile('user-1', viewer('streamer')), 'USER_NOT_FOUND');
      await expect(service.getProfile('user-1', viewer('admin'))).resolves.toMatchObject({
        id: 'user-1',
      });
    });
  });

  describe('search', () => {
    it('procura no nickname e no "conhecido como", só contas ativas, com cursor', async () => {
      prisma.user.findMany.mockResolvedValue([
        userRow({ id: 'a' }),
        userRow({ id: 'b' }),
        userRow({ id: 'c' }),
      ]);

      const page = await service.search({ search: 'kev', limit: 2, cursor: 'z' });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            accountActive: true,
            OR: [
              { nickname: { contains: 'kev', mode: 'insensitive' } },
              { knownAs: { contains: 'kev', mode: 'insensitive' } },
            ],
          },
          orderBy: [{ nickname: 'asc' }, { id: 'asc' }],
          take: 3,
          cursor: { id: 'z' },
          skip: 1,
        }),
      );
      expect(page.items.map((u) => u.id)).toEqual(['a', 'b']);
      expect(page.items[0]).not.toHaveProperty('email');
      expect(page.items[0]?.team).toEqual({
        id: 'team-1',
        name: 'teamfrost',
        tag: 'FROST',
        logoUrl: null,
      });
      expect(page.nextCursor).toBe(encodeCursor('b'));
    });

    it('admin também encontra contas desativadas', async () => {
      prisma.user.findMany.mockResolvedValue([]);

      await service.search({ limit: 20, cursor: undefined }, viewer('admin_master'));

      expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    });
  });

  describe('updateMe', () => {
    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.update.mockResolvedValue(userRow());
    });

    it('atualiza só os campos enviados e devolve o usuário logado', async () => {
      const me = await service.updateMe('user-1', {
        nickname: 'NOVO_NICK',
        description: null,
        inGameRole: 'RIFLE',
      });

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({
            nickname: 'NOVO_NICK',
            description: null,
            inGameRole: 'RIFLE',
            name: undefined,
            socialLinks: undefined,
          }) as unknown,
        }),
      );
      expect(me.email).toBe('kevin@test.local');
    });

    it('socialLinks null apaga o jsonb', async () => {
      await service.updateMe('user-1', { socialLinks: null });

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ socialLinks: Prisma.DbNull }) as unknown,
        }),
      );
    });

    it('recusa nickname de outro jogador, mas aceita o próprio', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'outro' });
      await expectAppError(
        service.updateMe('user-1', { nickname: 'GHOST_BR' }),
        'USER_NICKNAME_TAKEN',
      );

      prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
      await expect(service.updateMe('user-1', { nickname: 'KEVUZIN' })).resolves.toBeDefined();
    });

    it('avatar e banner novos precisam ser uploads do próprio usuário', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({
        avatarUrl: 'https://cdn/atual.png',
        bannerUrl: null,
      });

      await service.updateMe('user-1', {
        avatarUrl: 'http://s3/bucket/avatar/user-1/novo.png',
        bannerUrl: 'http://s3/bucket/banner/user-1/novo.png',
      });

      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(
        'http://s3/bucket/avatar/user-1/novo.png',
        'user-1',
        'avatar',
      );
      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(
        'http://s3/bucket/banner/user-1/novo.png',
        'user-1',
        'banner',
      );
    });

    it('reenviar a imagem atual não revalida o upload', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({
        avatarUrl: 'https://cdn/atual.png',
        bannerUrl: null,
      });

      await service.updateMe('user-1', { avatarUrl: 'https://cdn/atual.png' });

      expect(uploads.assertUsableUpload).not.toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalled();
    });

    it('imagem recusada não atualiza o perfil', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ avatarUrl: null, bannerUrl: null });
      uploads.assertUsableUpload.mockRejectedValue(new AppException(Errors.UPLOAD_INVALID));

      await expectAppError(
        service.updateMe('user-1', { avatarUrl: 'https://outro-site/x.png' }),
        'UPLOAD_INVALID',
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('recusa URL personalizada em uso', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'outro' });

      await expectAppError(
        service.updateMe('user-1', { customUrl: 'ghost' }),
        'USER_CUSTOM_URL_TAKEN',
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('updateStats', () => {
    it('grava as estatísticas e o log de auditoria', async () => {
      prisma.user.findUnique.mockResolvedValue({
        kdRatio: new Prisma.Decimal('1.20'),
        headshots: 10,
        mvps: 1,
      });
      prisma.user.update.mockResolvedValue({
        id: 'user-1',
        kdRatio: new Prisma.Decimal('2.05'),
        headshots: 10,
        mvps: 1,
      });

      const stats = await service.updateStats(viewer('admin'), 'user-1', { kdRatio: 2.05 });

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'user-1' }, data: { kdRatio: 2.05 } }),
      );
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: {
          actorId: 'viewer',
          action: 'user.stats_updated',
          entity: 'User',
          entityId: 'user-1',
          metadata: { before: { kdRatio: 1.2, headshots: 10, mvps: 1 }, after: { kdRatio: 2.05 } },
        },
      });
      expect(stats).toMatchObject({ kdRatio: 2.05, matches: 3, wins: 2 });
    });

    it('jogador inexistente', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expectAppError(
        service.updateStats(viewer('admin'), 'x', { mvps: 1 }),
        'USER_NOT_FOUND',
      );
    });
  });

  describe('listMatches', () => {
    it('jogador desativado não aparece para visitantes', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', accountActive: false });

      await expectAppError(
        service.listMatches('user-1', { limit: 20, cursor: undefined }),
        'USER_NOT_FOUND',
      );
    });

    it('ordena pelas mais recentes e pagina', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', accountActive: true });

      await service.listMatches('user-1', { limit: 10, cursor: undefined });

      expect(prisma.match.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ scheduledAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
          take: 11,
        }),
      );
    });
  });
});
