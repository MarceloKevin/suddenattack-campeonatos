import { Injectable } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { isAdminUserType } from '../../common/auth/user-type';
import { Clock } from '../../common/clock/clock';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import {
  cursorArgs,
  toPage,
  type Page,
  type PaginationQuery,
} from '../../common/pagination/pagination';
import { Prisma, type RosterSlot } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UploadsService } from '../uploads/uploads.service';
import { winRate } from '../users/domain/player-stats';
import { roleForSlot, rosterSlotViolation, TEAM_MAX_MEMBERS } from './domain/roster';
import type {
  CreateTeamDto,
  TeamDetail,
  TeamMatch,
  TeamStats,
  TeamSummary,
  UpdateTeamDto,
} from './dto/team.dto';
import {
  teamDetailInclude,
  teamHistorySelect,
  teamMatchSelect,
  teamSummarySelect,
  toTeamDetail,
  toTeamMatch,
  toTeamSummary,
} from './team.mapper';
import {
  activeMembershipOf,
  assertCaptain,
  findActiveTeam,
  isUniqueViolation,
  lockTeam,
} from './team-rules';

/** Torneios "ainda não iniciados": a inscrição do time excluído é removida. */
const NOT_STARTED = ['draft', 'open'] as const;

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
    private readonly clock: Clock,
  ) {}

  /** Quem cria vira capitão, na Lineup (createTeam do frontend). */
  async create(actor: AuthUser, dto: CreateTeamDto): Promise<TeamDetail> {
    if (await activeMembershipOf(this.prisma, actor.id)) {
      throw new AppException(Errors.TEAM_ALREADY_IN_TEAM);
    }
    await this.assertNameAndTagAvailable(dto.name, dto.tag);
    if (dto.logoUrl) await this.uploads.assertUsableUpload(dto.logoUrl, actor.id, 'team_logo');
    if (dto.bannerUrl) {
      await this.uploads.assertUsableUpload(dto.bannerUrl, actor.id, 'team_banner');
    }

    const now = this.clock.now();
    let teamId: string;
    try {
      teamId = await this.prisma.$transaction(async (tx) => {
        const team = await tx.team.create({
          data: {
            name: dto.name,
            tag: dto.tag,
            description: dto.description ?? null,
            logoUrl: dto.logoUrl ?? null,
            bannerUrl: dto.bannerUrl ?? null,
            socialLinks: dto.socialLinks ?? undefined,
            maxMembers: TEAM_MAX_MEMBERS,
            captainId: actor.id,
            createdAt: now,
            memberships: {
              create: { userId: actor.id, role: 'CAPITAO', rosterSlot: 'LINEUP', joinedAt: now },
            },
          },
          select: { id: true },
        });
        const cancelled = { status: 'CANCELLED' as const, respondedAt: now };
        await tx.teamInvite.updateMany({
          where: { userId: actor.id, status: 'PENDING' },
          data: cancelled,
        });
        await tx.teamJoinRequest.updateMany({
          where: { userId: actor.id, status: 'PENDING' },
          data: cancelled,
        });
        await audit(tx, {
          actorId: actor.id,
          action: 'team.created',
          entity: 'Team',
          entityId: team.id,
          metadata: { name: dto.name, tag: dto.tag },
        });
        return team.id;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        await this.assertNameAndTagAvailable(dto.name, dto.tag);
        throw new AppException(Errors.TEAM_ALREADY_IN_TEAM);
      }
      throw error;
    }
    return this.getDetail(teamId, actor.id);
  }

  async search(query: PaginationQuery & { search?: string }): Promise<Page<TeamSummary>> {
    const contains = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const rows = await this.prisma.team.findMany({
      where: {
        deletedAt: null,
        ...(contains
          ? { OR: [{ name: contains }, { tag: contains }, { captain: { nickname: contains } }] }
          : {}),
      },
      select: teamSummarySelect,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      ...cursorArgs(query),
    });
    return toPage(rows, query, toTeamSummary);
  }

  /** Time com membros, ex-membros, histórico e estatísticas. */
  async getDetail(teamId: string, viewerId?: string): Promise<TeamDetail> {
    const team = await this.prisma.team.findFirst({
      where: { id: teamId, deletedAt: null },
      include: teamDetailInclude,
    });
    if (!team) throw new AppException(Errors.TEAM_NOT_FOUND);

    const entryIds = await this.entryIds(teamId);
    const [history, stats] = await Promise.all([
      this.prisma.tournamentResult.findMany({
        where: { entryId: { in: entryIds } },
        select: teamHistorySelect,
        orderBy: [{ tournament: { endDate: 'desc' } }, { id: 'desc' }],
      }),
      this.computeStats(entryIds),
    ]);
    return toTeamDetail(team, history, stats, viewerId);
  }

  /** Só o capitão (updateTeamProfile). Logo/banner novos precisam ser uploads dele. */
  async update(actor: AuthUser, teamId: string, dto: UpdateTeamDto): Promise<TeamDetail> {
    const team = await findActiveTeam(this.prisma, teamId);
    assertCaptain(team, actor.id, 'gerenciar o time');
    if (dto.name || dto.tag) await this.assertNameAndTagAvailable(dto.name, dto.tag, teamId);

    const current = await this.prisma.team.findUniqueOrThrow({
      where: { id: teamId },
      select: { logoUrl: true, bannerUrl: true },
    });
    if (dto.logoUrl && dto.logoUrl !== current.logoUrl) {
      await this.uploads.assertUsableUpload(dto.logoUrl, actor.id, 'team_logo');
    }
    if (dto.bannerUrl && dto.bannerUrl !== current.bannerUrl) {
      await this.uploads.assertUsableUpload(dto.bannerUrl, actor.id, 'team_banner');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.team.update({
          where: { id: teamId },
          data: {
            name: dto.name,
            tag: dto.tag,
            description: dto.description,
            logoUrl: dto.logoUrl,
            bannerUrl: dto.bannerUrl,
            socialLinks: dto.socialLinks === null ? Prisma.DbNull : dto.socialLinks,
          },
        });
        await audit(tx, {
          actorId: actor.id,
          action: 'team.updated',
          entity: 'Team',
          entityId: teamId,
          metadata: { fields: Object.keys(dto) },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) await this.assertNameAndTagAvailable(dto.name, dto.tag, teamId);
      throw error;
    }
    return this.getDetail(teamId, actor.id);
  }

  /**
   * Soft delete (capitão ou admin). Bloqueia se o time está em torneio em andamento ou com
   * partidas geradas; remove as inscrições em torneios ainda não iniciados.
   */
  async delete(actor: AuthUser, teamId: string): Promise<void> {
    const team = await findActiveTeam(this.prisma, teamId);
    if (team.captainId !== actor.id && !isAdminUserType(actor.userType)) {
      throw new AppException(Errors.TEAM_CAPTAIN_REQUIRED('excluir o time'));
    }

    const entries = await this.prisma.tournamentTeamEntry.findMany({
      where: { teamId },
      select: {
        id: true,
        tournament: { select: { id: true, status: true } },
        _count: { select: { matchesAsTeam1: true, matchesAsTeam2: true } },
      },
    });
    const notStarted = entries.filter((e) =>
      (NOT_STARTED as readonly string[]).includes(e.tournament.status),
    );
    const blocked =
      entries.some((e) => e.tournament.status === 'active') ||
      notStarted.some((e) => e._count.matchesAsTeam1 + e._count.matchesAsTeam2 > 0);
    if (blocked) throw new AppException(Errors.TEAM_IN_ACTIVE_TOURNAMENT);

    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.team.update({ where: { id: teamId }, data: { deletedAt: now } });
      await tx.teamMembership.updateMany({
        where: { teamId, leftAt: null },
        data: { leftAt: now },
      });
      const cancelled = { status: 'CANCELLED' as const, respondedAt: now };
      await tx.teamInvite.updateMany({ where: { teamId, status: 'PENDING' }, data: cancelled });
      await tx.teamJoinRequest.updateMany({
        where: { teamId, status: 'PENDING' },
        data: cancelled,
      });
      await tx.tournamentTeamEntry.deleteMany({
        where: { id: { in: notStarted.map((e) => e.id) } },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'team.deleted',
        entity: 'Team',
        entityId: teamId,
        metadata: { removedFromTournaments: notStarted.map((e) => e.tournament.id) },
      });
    });
  }

  /** removeTeamMember: só o capitão; o capitão não pode ser removido. */
  async removeMember(
    actor: AuthUser,
    teamId: string,
    userId: string,
    reason: string | undefined,
  ): Promise<void> {
    const team = await findActiveTeam(this.prisma, teamId);
    assertCaptain(team, actor.id, 'remover jogadores');
    if (userId === team.captainId) throw new AppException(Errors.TEAM_CAPTAIN_CANNOT_BE_REMOVED);

    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.teamMembership.updateMany({
        where: { teamId, userId, leftAt: null },
        data: { leftAt: now, kickReason: reason ?? null },
      });
      if (count === 0) throw new AppException(Errors.TEAM_MEMBER_NOT_FOUND);
      await audit(tx, {
        actorId: actor.id,
        action: 'team.member_removed',
        entity: 'Team',
        entityId: teamId,
        metadata: { userId, reason: reason ?? null },
      });
    });
  }

  /** updateMemberRosterSlot + canAssignRosterSlot. */
  async updateRosterSlot(
    actor: AuthUser,
    teamId: string,
    userId: string,
    rosterSlot: RosterSlot,
  ): Promise<TeamDetail> {
    const team = await findActiveTeam(this.prisma, teamId);
    assertCaptain(team, actor.id, 'gerenciar o time');

    await this.prisma.$transaction(async (tx) => {
      await lockTeam(tx, teamId);
      const members = await tx.teamMembership.findMany({
        where: { teamId, leftAt: null },
        select: { id: true, userId: true, role: true, rosterSlot: true },
      });
      const violation = rosterSlotViolation(members, userId, rosterSlot);
      if (violation) {
        switch (violation.reason) {
          case 'PLAYER_NOT_FOUND':
            throw new AppException(Errors.ROSTER_PLAYER_NOT_FOUND);
          case 'LINEUP_FULL':
            throw new AppException(Errors.ROSTER_LINEUP_FULL(violation.max));
          case 'RESERVES_FULL':
            throw new AppException(Errors.ROSTER_RESERVES_FULL(violation.max));
          case 'OFFICIAL_FULL':
            throw new AppException(Errors.ROSTER_OFFICIAL_FULL(violation.max));
        }
      }
      const member = members.find((m) => m.userId === userId)!;
      if (member.rosterSlot === rosterSlot) return;

      await tx.teamMembership.update({
        where: { id: member.id },
        data: { rosterSlot, role: roleForSlot(member.role, rosterSlot) },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'team.roster_slot_changed',
        entity: 'Team',
        entityId: teamId,
        metadata: { userId, from: member.rosterSlot, to: rosterSlot },
      });
    });
    return this.getDetail(teamId, actor.id);
  }

  /** Sair do time; o capitão precisa transferir a capitania antes. */
  async leave(actor: AuthUser, teamId: string): Promise<void> {
    const team = await findActiveTeam(this.prisma, teamId);
    if (team.captainId === actor.id) throw new AppException(Errors.TEAM_CAPTAIN_MUST_TRANSFER);

    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.teamMembership.updateMany({
        where: { teamId, userId: actor.id, leftAt: null },
        data: { leftAt: now },
      });
      if (count === 0) throw new AppException(Errors.TEAM_NOT_A_MEMBER);
      await audit(tx, {
        actorId: actor.id,
        action: 'team.member_left',
        entity: 'Team',
        entityId: teamId,
      });
    });
  }

  /** O antigo capitão vira PLAYER (no mesmo slot); o novo vira CAPITAO. */
  async transferCaptain(actor: AuthUser, teamId: string, userId: string): Promise<TeamDetail> {
    const team = await findActiveTeam(this.prisma, teamId);
    assertCaptain(team, actor.id, 'transferir a capitania');
    if (userId === actor.id) throw new AppException(Errors.TEAM_ALREADY_CAPTAIN);

    await this.prisma.$transaction(async (tx) => {
      await lockTeam(tx, teamId);
      const target = await tx.teamMembership.findFirst({
        where: { teamId, userId, leftAt: null },
        select: { id: true },
      });
      if (!target) throw new AppException(Errors.TEAM_MEMBER_NOT_FOUND);

      // Rebaixa antes de promover: o índice parcial só permite um capitão ativo por time.
      await tx.teamMembership.updateMany({
        where: { teamId, userId: actor.id, leftAt: null },
        data: { role: 'PLAYER' },
      });
      await tx.teamMembership.update({ where: { id: target.id }, data: { role: 'CAPITAO' } });
      await tx.team.update({ where: { id: teamId }, data: { captainId: userId } });
      await audit(tx, {
        actorId: actor.id,
        action: 'team.captain_transferred',
        entity: 'Team',
        entityId: teamId,
        metadata: { from: actor.id, to: userId },
      });
    });
    return this.getDetail(teamId, actor.id);
  }

  /** Partidas do time em todos os torneios (inclusive agendadas), mais recentes primeiro. */
  async listMatches(teamId: string, query: PaginationQuery): Promise<Page<TeamMatch>> {
    await findActiveTeam(this.prisma, teamId);
    const entryIds = await this.entryIds(teamId);
    if (entryIds.length === 0) return { items: [], nextCursor: null };

    const rows = await this.prisma.match.findMany({
      where: {
        isBye: false,
        OR: [{ team1EntryId: { in: entryIds } }, { team2EntryId: { in: entryIds } }],
      },
      select: teamMatchSelect,
      orderBy: [{ scheduledAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      ...cursorArgs(query),
    });
    const mine = new Set(entryIds);
    return toPage(rows, query, (row) => toTeamMatch(row, mine));
  }

  // -------------------------------------------------------------------------------------

  private async entryIds(teamId: string): Promise<string[]> {
    const entries = await this.prisma.tournamentTeamEntry.findMany({
      where: { teamId },
      select: { id: true },
    });
    return entries.map((e) => e.id);
  }

  private async computeStats(entryIds: string[]): Promise<TeamStats> {
    if (entryIds.length === 0) {
      return { titles: 0, matches: 0, wins: 0, losses: 0, winRate: 0, points: 0 };
    }
    const played: Prisma.MatchWhereInput = {
      status: 'COMPLETED',
      isBye: false,
      OR: [{ team1EntryId: { in: entryIds } }, { team2EntryId: { in: entryIds } }],
    };
    const [matches, wins, losses, titles, points] = await Promise.all([
      this.prisma.match.count({ where: played }),
      this.prisma.match.count({ where: { ...played, winnerEntryId: { in: entryIds } } }),
      this.prisma.match.count({
        where: { ...played, winnerEntryId: { not: null, notIn: entryIds } },
      }),
      this.prisma.tournamentResult.count({ where: { entryId: { in: entryIds }, placement: 1 } }),
      this.prisma.tournamentResult.aggregate({
        where: { entryId: { in: entryIds } },
        _sum: { points: true },
      }),
    ]);
    return {
      titles,
      matches,
      wins,
      losses,
      winRate: winRate(wins, matches),
      points: points._sum.points ?? 0,
    };
  }

  /** Nome e TAG únicos (sem diferenciar maiúsculas) entre times não excluídos. */
  private async assertNameAndTagAvailable(
    name: string | undefined,
    tag: string | undefined,
    exceptTeamId?: string,
  ): Promise<void> {
    const others = { deletedAt: null, ...(exceptTeamId ? { id: { not: exceptTeamId } } : {}) };
    const [byTag, byName] = await Promise.all([
      tag ? this.prisma.team.findFirst({ where: { ...others, tag }, select: { id: true } }) : null,
      name
        ? this.prisma.team.findFirst({ where: { ...others, name }, select: { id: true } })
        : null,
    ]);
    if (byTag) throw new AppException(Errors.TEAM_TAG_TAKEN);
    if (byName) throw new AppException(Errors.TEAM_NAME_TAKEN);
  }
}
