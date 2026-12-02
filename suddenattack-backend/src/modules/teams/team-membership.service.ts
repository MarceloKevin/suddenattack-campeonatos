import { Injectable } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { Clock } from '../../common/clock/clock';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { JoinRequest, MyInvite, TeamDetail } from './dto/team.dto';
import { myInviteInclude, teamRefSelect, toMyInvite, userRefSelect } from './team.mapper';
import {
  activeMembershipOf,
  addMember,
  assertCaptain,
  findActiveTeam,
  isUniqueViolation,
} from './team-rules';
import { TeamsService } from './teams.service';

const joinRequestInclude = {
  team: { select: teamRefSelect },
  user: { select: { ...userRefSelect, inGameRole: true } },
} as const;

/** Convites (capitão → jogador) e pedidos de entrada (jogador → capitão). */
@Injectable()
export class TeamMembershipService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teams: TeamsService,
    private readonly clock: Clock,
  ) {}

  // ---------------------------------------------------------------------------------------
  // Convites — regras e mensagens de sendTeamInvite no AuthContext
  // ---------------------------------------------------------------------------------------

  async invite(actor: AuthUser, teamId: string, nickname: string): Promise<TeamDetail> {
    const team = await findActiveTeam(this.prisma, teamId);
    assertCaptain(team, actor.id, 'convidar jogadores');

    const target = await this.prisma.user.findUnique({
      where: { nickname },
      select: { id: true, nickname: true, accountActive: true },
    });
    if (!target || !target.accountActive) throw new AppException(Errors.TEAM_PLAYER_NOT_FOUND);

    const membership = await activeMembershipOf(this.prisma, target.id);
    if (membership?.teamId === teamId) {
      throw new AppException(Errors.TEAM_PLAYER_ALREADY_MEMBER(target.nickname));
    }
    if (membership) throw new AppException(Errors.TEAM_PLAYER_IN_OTHER_TEAM(target.nickname));

    const pending = await this.prisma.teamInvite.findFirst({
      where: { teamId, userId: target.id, status: 'PENDING' },
      select: { id: true },
    });
    if (pending) throw new AppException(Errors.TEAM_INVITE_ALREADY_PENDING(target.nickname));

    const members = await this.prisma.teamMembership.count({ where: { teamId, leftAt: null } });
    if (members >= team.maxMembers) throw new AppException(Errors.TEAM_FULL(team.maxMembers));

    try {
      await this.prisma.$transaction(async (tx) => {
        const invite = await tx.teamInvite.create({
          data: { teamId, userId: target.id, invitedById: actor.id, createdAt: this.clock.now() },
          select: { id: true },
        });
        await audit(tx, {
          actorId: actor.id,
          action: 'team.invite_sent',
          entity: 'Team',
          entityId: teamId,
          metadata: { inviteId: invite.id, userId: target.id },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppException(Errors.TEAM_INVITE_ALREADY_PENDING(target.nickname));
      }
      throw error;
    }
    return this.teams.getDetail(teamId, actor.id);
  }

  async cancelInvite(actor: AuthUser, teamId: string, inviteId: string): Promise<void> {
    const team = await findActiveTeam(this.prisma, teamId);
    assertCaptain(team, actor.id, 'cancelar convites');

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.teamInvite.updateMany({
        where: { id: inviteId, teamId, status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: this.clock.now() },
      });
      if (count === 0) throw new AppException(Errors.TEAM_INVITE_NOT_FOUND);
      await audit(tx, {
        actorId: actor.id,
        action: 'team.invite_cancelled',
        entity: 'Team',
        entityId: teamId,
        metadata: { inviteId },
      });
    });
  }

  async myInvites(userId: string): Promise<MyInvite[]> {
    const invites = await this.prisma.teamInvite.findMany({
      where: { userId, status: 'PENDING', team: { deletedAt: null } },
      include: myInviteInclude,
      orderBy: { createdAt: 'desc' },
    });
    return invites.map(toMyInvite);
  }

  /** Aceitar: entra no time como PLAYER, fora da escalação. */
  async acceptInvite(actor: AuthUser, inviteId: string): Promise<TeamDetail> {
    const invite = await this.pendingInviteFor(actor.id, inviteId);
    if (await activeMembershipOf(this.prisma, actor.id)) {
      throw new AppException(Errors.TEAM_ALREADY_IN_TEAM);
    }
    const team = await findActiveTeam(this.prisma, invite.teamId);
    const now = this.clock.now();

    await this.prisma.$transaction(async (tx) => {
      await tx.teamInvite.update({
        where: { id: invite.id },
        data: { status: 'ACCEPTED', respondedAt: now },
      });
      await addMember(tx, team, actor.id, now);
      await audit(tx, {
        actorId: actor.id,
        action: 'team.invite_accepted',
        entity: 'Team',
        entityId: team.id,
        metadata: { inviteId },
      });
    });
    return this.teams.getDetail(team.id, actor.id);
  }

  async declineInvite(actor: AuthUser, inviteId: string): Promise<void> {
    const invite = await this.pendingInviteFor(actor.id, inviteId);
    await this.prisma.$transaction(async (tx) => {
      await tx.teamInvite.update({
        where: { id: invite.id },
        data: { status: 'DECLINED', respondedAt: this.clock.now() },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'team.invite_declined',
        entity: 'Team',
        entityId: invite.teamId,
        metadata: { inviteId },
      });
    });
  }

  // ---------------------------------------------------------------------------------------
  // Pedidos de entrada — substituem o requestJoinTeam do protótipo (que entrava direto)
  // ---------------------------------------------------------------------------------------

  async requestJoin(actor: AuthUser, teamId: string): Promise<JoinRequest> {
    const team = await findActiveTeam(this.prisma, teamId);
    if (await activeMembershipOf(this.prisma, actor.id)) {
      throw new AppException(Errors.TEAM_ALREADY_IN_TEAM);
    }
    const members = await this.prisma.teamMembership.count({ where: { teamId, leftAt: null } });
    if (members >= team.maxMembers) throw new AppException(Errors.TEAM_FULL(team.maxMembers));

    try {
      const request = await this.prisma.$transaction(async (tx) => {
        const created = await tx.teamJoinRequest.create({
          data: { teamId, userId: actor.id, createdAt: this.clock.now() },
          include: joinRequestInclude,
        });
        await audit(tx, {
          actorId: actor.id,
          action: 'team.join_requested',
          entity: 'Team',
          entityId: teamId,
          metadata: { requestId: created.id },
        });
        return created;
      });
      return { ...request, createdAt: request.createdAt.toISOString() };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppException(Errors.TEAM_JOIN_REQUEST_ALREADY_PENDING);
      }
      throw error;
    }
  }

  async listJoinRequests(actor: AuthUser, teamId: string): Promise<JoinRequest[]> {
    const team = await findActiveTeam(this.prisma, teamId);
    assertCaptain(team, actor.id, 'ver as solicitações');
    const requests = await this.prisma.teamJoinRequest.findMany({
      where: { teamId, status: 'PENDING' },
      include: joinRequestInclude,
      orderBy: { createdAt: 'asc' },
    });
    return requests.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async acceptJoinRequest(actor: AuthUser, requestId: string): Promise<TeamDetail> {
    const { request, team } = await this.pendingRequestForCaptain(actor, requestId);
    const membership = await activeMembershipOf(this.prisma, request.userId);
    if (membership) throw new AppException(Errors.TEAM_PLAYER_IN_OTHER_TEAM(request.user.nickname));
    const now = this.clock.now();

    await this.prisma.$transaction(async (tx) => {
      await tx.teamJoinRequest.update({
        where: { id: request.id },
        data: { status: 'ACCEPTED', respondedAt: now },
      });
      await addMember(tx, team, request.userId, now);
      await audit(tx, {
        actorId: actor.id,
        action: 'team.join_request_accepted',
        entity: 'Team',
        entityId: team.id,
        metadata: { requestId, userId: request.userId },
      });
    });
    return this.teams.getDetail(team.id, actor.id);
  }

  async declineJoinRequest(actor: AuthUser, requestId: string): Promise<void> {
    const { request, team } = await this.pendingRequestForCaptain(actor, requestId);
    await this.prisma.$transaction(async (tx) => {
      await tx.teamJoinRequest.update({
        where: { id: request.id },
        data: { status: 'DECLINED', respondedAt: this.clock.now() },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'team.join_request_declined',
        entity: 'Team',
        entityId: team.id,
        metadata: { requestId, userId: request.userId },
      });
    });
  }

  // -------------------------------------------------------------------------------------

  private async pendingInviteFor(userId: string, inviteId: string) {
    const invite = await this.prisma.teamInvite.findFirst({
      where: { id: inviteId, userId, status: 'PENDING' },
      select: { id: true, teamId: true },
    });
    if (!invite) throw new AppException(Errors.TEAM_INVITE_NOT_FOUND);
    return invite;
  }

  private async pendingRequestForCaptain(actor: AuthUser, requestId: string) {
    const request = await this.prisma.teamJoinRequest.findFirst({
      where: { id: requestId, status: 'PENDING' },
      select: { id: true, teamId: true, userId: true, user: { select: { nickname: true } } },
    });
    if (!request) throw new AppException(Errors.TEAM_JOIN_REQUEST_NOT_FOUND);
    const team = await findActiveTeam(this.prisma, request.teamId);
    assertCaptain(team, actor.id, 'responder solicitações');
    return { request, team };
  }
}
