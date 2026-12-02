import { Injectable } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { TournamentEngineService } from '../tournament-engine/tournament-engine.service';
import { lockTournament } from '../tournaments/tournament-lock';
import { vetoSideFor } from './domain/match-permissions';
import type { VetoAction } from './domain/match-rules';
import { assertMapScore, playedMapsOf, seriesScore } from './domain/series';
import { applyVetoAction, vetoState, type VetoDecision } from './domain/veto';
import { runRule } from './match-errors';
import {
  assertPlayable,
  loadMatchContext,
  lockMatch,
  viewerContext,
  type MatchContextRow,
} from './match-context';

type Db = Prisma.TransactionClient;

/** Veto de mapas e placar por mapa (o placar da série é derivado dos mapas). */
@Injectable()
export class MatchVetoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: TournamentEngineService,
  ) {}

  /**
   * Ban/pick na vez do lado: o capitão age pelo próprio time; o admin conduz pelo lado da vez.
   * Com a última ação, o mapa que sobra vira o decisivo.
   */
  async act(
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
    input: { mapId: string; action: VetoAction },
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockMatch(tx, matchId);
      const match = await this.editableMatch(tx, actor, tournamentId, matchId);
      const pool = await this.poolOf(tx, tournamentId);
      const decisions = await this.decisionsOf(tx, matchId);

      const state = runRule(() => vetoState(match.format, pool, decisions));
      if (!state.turn) throw new AppException(Errors.MATCH_VETO_COMPLETE);
      const side = vetoSideFor(viewerContext(match, actor), state.turn);
      if (!side) throw new AppException(Errors.MATCH_VETO_FORBIDDEN);

      const created = runRule(() =>
        applyVetoAction(match.format, pool, decisions, { ...input, side }),
      );
      await tx.matchMap.createMany({ data: created.map((d) => ({ matchId, ...d })) });
      await audit(tx, {
        actorId: actor.id,
        action: 'match.veto_action',
        entity: 'Match',
        entityId: matchId,
        metadata: { tournamentId, step: state.turn.step, side, ...input },
      });
    });
  }

  /** Admin recomeça o veto (só sem placar lançado nos mapas e com a partida em aberto). */
  async reset(actor: AuthUser, tournamentId: string, matchId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockMatch(tx, matchId);
      const match = await loadMatchContext(tx, tournamentId, matchId, actor);
      if (match.status === 'COMPLETED') throw new AppException(Errors.MATCH_VETO_LOCKED);
      const scored = await tx.matchMap.count({
        where: { matchId, OR: [{ team1Score: { not: null } }, { team2Score: { not: null } }] },
      });
      if (scored > 0) throw new AppException(Errors.MATCH_VETO_HAS_SCORES);
      await tx.matchMap.deleteMany({ where: { matchId } });
      await audit(tx, {
        actorId: actor.id,
        action: 'match.veto_reset',
        entity: 'Match',
        entityId: matchId,
        metadata: { tournamentId },
      });
    });
  }

  /**
   * Placar de um mapa jogado (admin). A série é recalculada: decidida → resultado lançado pelo
   * engine (avança a chave); deixou de estar decidida → resultado desfeito; senão placar parcial.
   */
  async setMapScore(
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
    mapNumber: number,
    score: { team1Score: number; team2Score: number },
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockTournament(tx, tournamentId);
      const match = await loadMatchContext(tx, tournamentId, matchId, actor);
      const status = match.tournament.status;
      if (status !== 'active' && status !== 'finished') {
        throw new AppException(Errors.MATCH_TOURNAMENT_NOT_ACTIVE);
      }
      assertPlayable(match);
      runRule(() => assertMapScore(score.team1Score, score.team2Score));

      const rows = await tx.matchMap.findMany({ where: { matchId } });
      const played = playedMapsOf(
        rows.map((r) => ({ ...r, status: r.status as VetoDecision['status'] })),
      );
      const target = played[mapNumber - 1];
      if (!target) throw new AppException(Errors.MATCH_MAP_NOT_FOUND);
      const next = played.map((m) => (m.number === mapNumber ? { ...m, ...score } : m));
      const series = runRule(() => seriesScore(match.format, next));

      const row = rows.find((r) => r.mapId === target.mapId)!;
      await tx.matchMap.update({ where: { id: row.id }, data: { ...score, status: 'PICKED' } });
      await audit(tx, {
        actorId: actor.id,
        action: 'match.map_score_set',
        entity: 'Match',
        entityId: matchId,
        metadata: { tournamentId, mapNumber, mapId: target.mapId, ...score },
      });

      if (series.winner) {
        await this.engine.setResultInTransaction(tx, actor, tournamentId, matchId, {
          score1: series.score1,
          score2: series.score2,
          winner: series.winner,
        });
        return;
      }
      if (match.status === 'COMPLETED') {
        await this.engine.reopenInTransaction(tx, actor, tournamentId, matchId);
      }
      await tx.match.update({
        where: { id: matchId },
        data: {
          team1Score: series.score1,
          team2Score: series.score2,
          status: 'LIVE',
          version: { increment: 1 },
        },
      });
    });
  }

  private async editableMatch(
    tx: Db,
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
  ): Promise<MatchContextRow> {
    const match = await loadMatchContext(tx, tournamentId, matchId, actor);
    assertPlayable(match);
    if (match.status === 'COMPLETED' || match.tournament.status === 'finished') {
      throw new AppException(Errors.MATCH_VETO_LOCKED);
    }
    return match;
  }

  private async poolOf(tx: Db, tournamentId: string): Promise<string[]> {
    const maps = await tx.tournamentMap.findMany({
      where: { tournamentId },
      orderBy: { order: 'asc' },
      select: { mapId: true },
    });
    return maps.map((m) => m.mapId);
  }

  private async decisionsOf(tx: Db, matchId: string): Promise<VetoDecision[]> {
    const rows = await tx.matchMap.findMany({
      where: { matchId },
      orderBy: { order: 'asc' },
      select: { mapId: true, order: true, status: true, pickedBy: true },
    });
    return rows.map((r) => ({ ...r, status: r.status as VetoDecision['status'] }));
  }
}
