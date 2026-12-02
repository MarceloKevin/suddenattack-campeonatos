import { Injectable, Logger } from '@nestjs/common';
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
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { lockTournament } from '../tournaments/tournament-lock';
import { UploadsService } from '../uploads/uploads.service';
import type { ChatMessageView, MatchDetail } from './dto/match.dto';
import {
  assertPlayable,
  loadMatchContext,
  viewerContext,
  type MatchContextRow,
} from './match-context';
import {
  chatMessageInclude,
  matchDetailInclude,
  toChatMessage,
  toMatchDetail,
} from './match.mapper';

type Db = Prisma.TransactionClient;

/** Detalhe, agenda, liberação, provas, chat e chamado ao admin de uma partida. */
@Injectable()
export class MatchesService {
  private readonly logger = new Logger(MatchesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly uploads: UploadsService,
    private readonly notifications: NotificationsService,
  ) {}

  async getDetail(tournamentId: string, matchId: string, viewer?: AuthUser): Promise<MatchDetail> {
    await loadMatchContext(this.prisma, tournamentId, matchId, viewer);
    const row = await this.prisma.match.findUniqueOrThrow({
      where: { id: matchId },
      include: matchDetailInclude,
    });
    return toMatchDetail(row, viewer);
  }

  /** Data/hora, transmissão e servidor (admin). */
  async schedule(
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
    dto: { scheduledAt: string | null; streamUrl: string | null; server: string | null },
  ): Promise<MatchDetail> {
    await this.prisma.$transaction(async (tx) => {
      await loadMatchContext(tx, tournamentId, matchId, actor);
      const data = {
        scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
        streamUrl: dto.streamUrl,
        server: dto.server || null,
      };
      await tx.match.update({
        where: { id: matchId },
        data: { ...data, version: { increment: 1 } },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'match.schedule_updated',
        entity: 'Match',
        entityId: matchId,
        metadata: { tournamentId, ...data, scheduledAt: dto.scheduledAt },
      });
    });
    return this.getDetail(tournamentId, matchId, actor);
  }

  /** Porta de releaseMatch: partida LIVE (admin), com os dois lados definidos. */
  async release(actor: AuthUser, tournamentId: string, matchId: string): Promise<MatchDetail> {
    await this.prisma.$transaction(async (tx) => {
      await lockTournament(tx, tournamentId);
      const match = await loadMatchContext(tx, tournamentId, matchId, actor);
      if (match.tournament.status !== 'active') {
        throw new AppException(Errors.MATCH_TOURNAMENT_NOT_ACTIVE);
      }
      assertPlayable(match);
      if (match.status === 'COMPLETED') throw new AppException(Errors.MATCH_ALREADY_COMPLETED);
      if (match.status === 'LIVE') return;
      await tx.match.update({
        where: { id: matchId },
        data: { status: 'LIVE', startedAt: this.clock.now(), version: { increment: 1 } },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'match.released',
        entity: 'Match',
        entityId: matchId,
        metadata: { tournamentId },
      });
    });
    this.logger.log({ tournamentId, matchId, actorId: actor.id }, 'Partida liberada');
    return this.getDetail(tournamentId, matchId, actor);
  }

  /** Porta de addMatchEvidence: print via upload, por escalados e admins. */
  async addEvidence(
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
    dto: { imageUrl: string; comment: string },
  ): Promise<MatchDetail> {
    const match = await this.participantMatch(this.prisma, actor, tournamentId, matchId);
    await this.uploads.assertUsableUpload(dto.imageUrl, actor.id, 'match_evidence');
    await this.prisma.matchEvidence.create({
      data: {
        matchId: match.id,
        imageUrl: dto.imageUrl,
        comment: dto.comment,
        uploadedById: actor.id,
        createdAt: this.clock.now(),
      },
    });
    return this.getDetail(tournamentId, matchId, actor);
  }

  /** Chat (leitura): escalados e admins; mais recentes primeiro. */
  async listChat(
    viewer: AuthUser,
    tournamentId: string,
    matchId: string,
    query: PaginationQuery,
  ): Promise<Page<ChatMessageView>> {
    await this.participantMatch(this.prisma, viewer, tournamentId, matchId);
    const rows = await this.prisma.matchChatMessage.findMany({
      where: { matchId },
      include: chatMessageInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...cursorArgs(query),
    });
    return toPage(rows, query, (m) => toChatMessage(m, isAdminUserType));
  }

  /** Porta de addMatchChatMessage, restrito a escalados e admins. */
  async sendChat(
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
    text: string,
  ): Promise<ChatMessageView> {
    await this.participantMatch(this.prisma, actor, tournamentId, matchId);
    const message = await this.prisma.matchChatMessage.create({
      data: { matchId, userId: actor.id, text, createdAt: this.clock.now() },
      include: chatMessageInclude,
    });
    return toChatMessage(message, isAdminUserType);
  }

  /**
   * Porta de callMatchAdmin: só escalados, uma vez por partida. Grava a mensagem de sistema no
   * chat e, depois do commit, notifica os admins.
   */
  async callAdmin(actor: AuthUser, tournamentId: string, matchId: string): Promise<MatchDetail> {
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const match = await loadMatchContext(tx, tournamentId, matchId, actor);
      assertPlayable(match);
      if (!viewerContext(match, actor).playerSlot) {
        throw new AppException(Errors.MATCH_CALL_ADMIN_FORBIDDEN);
      }
      const { count } = await tx.match.updateMany({
        where: { id: matchId, adminCalledAt: null },
        data: { adminCalledAt: now, adminCalledById: actor.id },
      });
      if (count === 0) throw new AppException(Errors.MATCH_ADMIN_ALREADY_CALLED);
      await tx.matchChatMessage.create({
        data: {
          matchId,
          system: true,
          text: `${actor.nickname} chamou um ADMIN para esta partida.`,
          createdAt: now,
        },
      });
    });
    await this.notifications.notifyAdmins(
      'MATCH_ADMIN_CALLED',
      { tournamentId, matchId, calledById: actor.id },
      matchId,
    );
    this.logger.log({ tournamentId, matchId, actorId: actor.id }, 'Admin chamado na partida');
    return this.getDetail(tournamentId, matchId, actor);
  }

  /** Admin marca o chamado como atendido (fica registrado no chat). */
  async resolveAdminCall(
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
  ): Promise<MatchDetail> {
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const match = await loadMatchContext(tx, tournamentId, matchId, actor);
      if (!match.adminCalledAt) throw new AppException(Errors.MATCH_ADMIN_NOT_CALLED);
      const { count } = await tx.match.updateMany({
        where: { id: matchId, adminCallResolvedAt: null },
        data: { adminCallResolvedAt: now, adminCallResolvedById: actor.id },
      });
      if (count === 0) throw new AppException(Errors.MATCH_ADMIN_CALL_RESOLVED);
      await tx.matchChatMessage.create({
        data: {
          matchId,
          system: true,
          text: `Chamado atendido por ${actor.nickname}.`,
          createdAt: now,
        },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'match.admin_call_resolved',
        entity: 'Match',
        entityId: matchId,
        metadata: { tournamentId },
      });
    });
    return this.getDetail(tournamentId, matchId, actor);
  }

  /** Partida jogável em que o usuário está escalado (ou é admin). */
  private async participantMatch(
    db: Db,
    viewer: AuthUser,
    tournamentId: string,
    matchId: string,
  ): Promise<MatchContextRow> {
    const match = await loadMatchContext(db, tournamentId, matchId, viewer);
    const ctx = viewerContext(match, viewer);
    if (!ctx.playerSlot && !ctx.isAdmin) throw new AppException(Errors.MATCH_PARTICIPANT_REQUIRED);
    assertPlayable(match);
    return match;
  }
}
