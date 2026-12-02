import { Injectable } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { isAdminUserType } from '../../common/auth/user-type';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import {
  cursorArgs,
  toPage,
  type Page,
  type PaginationQuery,
} from '../../common/pagination/pagination';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UploadsService } from '../uploads/uploads.service';
import type {
  Me,
  PublicProfile,
  RecentMatch,
  UpdateMeDto,
  UpdateStatsDto,
  UserStats,
  UserSummary,
} from './dto/user.dto';
import { titlesByStructure, winRate } from './domain/player-stats';
import { recentMatchSelect, toRecentMatch } from './recent-match.mapper';
import { toMe, toUserSummary, withCurrentTeam } from './user.mapper';

const PROFILE_RECENT_MATCHES = 5;
const PROFILE_ACHIEVEMENTS = 4;

type ManualStats = { kdRatio: Prisma.Decimal; headshots: number; mvps: number };

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
  ) {}

  /** Perfil público por ID ou URL personalizada (sem e-mail). */
  async getProfile(idOrCustomUrl: string, viewer?: AuthUser): Promise<PublicProfile> {
    const user =
      (await this.prisma.user.findUnique({
        where: { id: idOrCustomUrl },
        include: withCurrentTeam,
      })) ??
      (await this.prisma.user.findUnique({
        where: { customUrl: idOrCustomUrl.toLowerCase() },
        include: withCurrentTeam,
      }));
    this.assertVisible(user, viewer);

    const entryIds = await this.playerEntryIds(user.id);
    const [stats, titles, achievements, recentMatches] = await Promise.all([
      this.computeStats(entryIds, user),
      this.championshipStructures(entryIds),
      this.latestResults(entryIds),
      this.recentMatches(entryIds, { limit: PROFILE_RECENT_MATCHES, cursor: undefined }),
    ]);

    const { email, accountActive, ...publicFields } = toMe(user);
    return {
      ...publicFields,
      stats,
      titlesByFormat: titlesByStructure(titles),
      achievements,
      recentMatches: recentMatches.items,
    };
  }

  /** Busca por trecho do nickname ou do "conhecido como", em ordem alfabética de nickname. */
  async search(
    query: PaginationQuery & { search?: string },
    viewer?: AuthUser,
  ): Promise<Page<UserSummary>> {
    const where: Prisma.UserWhereInput = {
      ...(this.canSeeInactive(viewer) ? {} : { accountActive: true }),
      ...(query.search
        ? {
            OR: [
              { nickname: { contains: query.search, mode: 'insensitive' } },
              { knownAs: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.user.findMany({
      where,
      include: withCurrentTeam,
      orderBy: [{ nickname: 'asc' }, { id: 'asc' }],
      ...cursorArgs(query),
    });
    return toPage(rows, query, toUserSummary);
  }

  /** Partidas concluídas do jogador, mais recentes primeiro. */
  async listMatches(
    userId: string,
    query: PaginationQuery,
    viewer?: AuthUser,
  ): Promise<Page<RecentMatch>> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, accountActive: true },
    });
    this.assertVisible(user, viewer);
    return this.recentMatches(await this.playerEntryIds(user.id), query);
  }

  async updateMe(userId: string, dto: UpdateMeDto): Promise<Me> {
    if (dto.nickname || dto.customUrl) {
      await this.assertAvailable(userId, dto.nickname, dto.customUrl ?? undefined);
    }
    await this.assertImages(userId, dto);

    const data: Prisma.UserUpdateInput = {
      name: dto.name,
      nickname: dto.nickname,
      knownAs: dto.knownAs,
      accountId: dto.accountId,
      customUrl: dto.customUrl,
      description: dto.description,
      inGameRole: dto.inGameRole,
      avatarUrl: dto.avatarUrl,
      bannerUrl: dto.bannerUrl,
      socialLinks: dto.socialLinks === null ? Prisma.DbNull : dto.socialLinks,
    };

    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data,
        include: withCurrentTeam,
      });
      return toMe(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        await this.assertAvailable(userId, dto.nickname, dto.customUrl ?? undefined);
      }
      throw error;
    }
  }

  /** Estatísticas sem fonte automática (K/D, headshots, MVPs), editadas por admin. */
  async updateStats(actor: AuthUser, userId: string, dto: UpdateStatsDto): Promise<UserStats> {
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { kdRatio: true, headshots: true, mvps: true },
    });
    if (!before) throw new AppException(Errors.USER_NOT_FOUND);

    const after = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: dto,
        select: { id: true, kdRatio: true, headshots: true, mvps: true },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'user.stats_updated',
        entity: 'User',
        entityId: userId,
        metadata: {
          before: { ...before, kdRatio: before.kdRatio.toNumber() },
          after: { ...dto },
        },
      });
      return updated;
    });

    return this.computeStats(await this.playerEntryIds(userId), after);
  }

  // -------------------------------------------------------------------------------------

  /**
   * Avatar e banner novos precisam ser uploads do próprio usuário. Reenviar o valor atual (ex.:
   * formulário inteiro com a imagem que já estava lá) não é revalidado.
   */
  private async assertImages(userId: string, dto: UpdateMeDto): Promise<void> {
    if (!dto.avatarUrl && !dto.bannerUrl) return;
    const current = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { avatarUrl: true, bannerUrl: true },
    });
    if (dto.avatarUrl && dto.avatarUrl !== current.avatarUrl) {
      await this.uploads.assertUsableUpload(dto.avatarUrl, userId, 'avatar');
    }
    if (dto.bannerUrl && dto.bannerUrl !== current.bannerUrl) {
      await this.uploads.assertUsableUpload(dto.bannerUrl, userId, 'banner');
    }
  }

  private canSeeInactive(viewer?: AuthUser): boolean {
    return Boolean(viewer && isAdminUserType(viewer.userType));
  }

  /** Contas desativadas só aparecem para admins. */
  private assertVisible<T extends { accountActive: boolean }>(
    user: T | null,
    viewer?: AuthUser,
  ): asserts user is T {
    if (!user || (!user.accountActive && !this.canSeeInactive(viewer))) {
      throw new AppException(Errors.USER_NOT_FOUND);
    }
  }

  /** Inscrições em que o jogador estava escalado (lineup/reserva) ou foi sorteado no MIX. */
  private async playerEntryIds(userId: string): Promise<string[]> {
    const [lineups, mixEntries] = await Promise.all([
      this.prisma.tournamentEntryPlayer.findMany({ where: { userId }, select: { entryId: true } }),
      this.prisma.tournamentPlayerEntry.findMany({
        where: { userId, mixTeamEntryId: { not: null } },
        select: { mixTeamEntryId: true },
      }),
    ]);
    return [
      ...new Set([
        ...lineups.map((l) => l.entryId),
        ...mixEntries.flatMap((m) => (m.mixTeamEntryId ? [m.mixTeamEntryId] : [])),
      ]),
    ];
  }

  private playedMatchesWhere(entryIds: string[]): Prisma.MatchWhereInput {
    return {
      status: 'COMPLETED',
      isBye: false,
      OR: [{ team1EntryId: { in: entryIds } }, { team2EntryId: { in: entryIds } }],
    };
  }

  private async computeStats(entryIds: string[], manual: ManualStats): Promise<UserStats> {
    const manualStats = {
      kdRatio: manual.kdRatio.toNumber(),
      headshots: manual.headshots,
      mvps: manual.mvps,
    };
    if (entryIds.length === 0) {
      return { matches: 0, wins: 0, losses: 0, winRate: 0, ...manualStats };
    }
    const played = this.playedMatchesWhere(entryIds);
    const [matches, wins, losses] = await Promise.all([
      this.prisma.match.count({ where: played }),
      this.prisma.match.count({ where: { ...played, winnerEntryId: { in: entryIds } } }),
      this.prisma.match.count({
        where: { ...played, winnerEntryId: { not: null, notIn: entryIds } },
      }),
    ]);
    return { matches, wins, losses, winRate: winRate(wins, matches), ...manualStats };
  }

  private async recentMatches(
    entryIds: string[],
    query: PaginationQuery,
  ): Promise<Page<RecentMatch>> {
    if (entryIds.length === 0) return { items: [], nextCursor: null };
    const rows = await this.prisma.match.findMany({
      where: this.playedMatchesWhere(entryIds),
      select: recentMatchSelect,
      orderBy: [{ scheduledAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      ...cursorArgs(query),
    });
    const mine = new Set(entryIds);
    return toPage(rows, query, (row) => toRecentMatch(row, mine));
  }

  private async championshipStructures(entryIds: string[]) {
    if (entryIds.length === 0) return [];
    const titles = await this.prisma.tournamentResult.findMany({
      where: { entryId: { in: entryIds }, placement: 1 },
      select: { tournament: { select: { structure: true } } },
    });
    return titles.map((t) => t.tournament.structure);
  }

  private async latestResults(entryIds: string[]): Promise<PublicProfile['achievements']> {
    if (entryIds.length === 0) return [];
    const results = await this.prisma.tournamentResult.findMany({
      where: { entryId: { in: entryIds } },
      orderBy: [{ tournament: { endDate: 'desc' } }, { id: 'desc' }],
      take: PROFILE_ACHIEVEMENTS,
      select: {
        placement: true,
        points: true,
        tournament: { select: { id: true, name: true, structure: true, endDate: true } },
      },
    });
    return results.map((r) => ({
      tournamentId: r.tournament.id,
      tournamentName: r.tournament.name,
      structure: r.tournament.structure,
      placement: r.placement,
      points: r.points,
      date: r.tournament.endDate.toISOString(),
    }));
  }

  private async assertAvailable(
    userId: string,
    nickname: string | undefined,
    customUrl: string | undefined,
  ): Promise<void> {
    const [byNickname, byCustomUrl] = await Promise.all([
      nickname ? this.prisma.user.findUnique({ where: { nickname }, select: { id: true } }) : null,
      customUrl
        ? this.prisma.user.findUnique({ where: { customUrl }, select: { id: true } })
        : null,
    ]);
    if (byNickname && byNickname.id !== userId) {
      throw new AppException(Errors.USER_NICKNAME_TAKEN);
    }
    if (byCustomUrl && byCustomUrl.id !== userId) {
      throw new AppException(Errors.USER_CUSTOM_URL_TAKEN);
    }
  }
}
