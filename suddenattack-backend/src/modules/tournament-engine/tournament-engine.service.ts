import { Injectable, Logger } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { Clock } from '../../common/clock/clock';
import { SAO_PAULO_OFFSET_HOURS } from '../../common/domain/sao-paulo-time';
import { entryDisplay, entryDisplaySelect } from '../../common/domain/tournament-entry';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { RandomSource } from '../../common/random/random';
import { SEEDED_RNG_ALGORITHM, seededRandom } from '../../common/random/seeded-rng';
import type { Prisma, Tournament } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import {
  DEFAULT_QUALIFY_PER_GROUP,
  isMixStructure,
} from '../tournaments/domain/tournament-settings';
import { lockTournament } from '../tournaments/tournament-lock';
import {
  applyMatchResult,
  applyPrizeTiers,
  bracketChampion,
  bracketMatches,
  computeFinalPlacements,
  computeGroupStandings,
  generateGroupMatches,
  generateGroups,
  generateKnockoutBracket,
  groupQualifiers,
  isGroupsStructure,
  isGroupStageComplete,
  MAX_BRACKET_TEAMS,
  reopenMatch,
  resolveGroupCount,
  resolvePhaseFormats,
  seedOrder,
  toStandingMatch,
  type EngineMatch,
  type GroupPositions,
  type MatchResultInput,
  type ScheduleOptions,
} from './domain';
import { runEngine } from './engine-errors';
import { createMatchData, matchStateData, stateChanged, toEngineMatch } from './engine.mapper';

type Db = Prisma.TransactionClient;

const PLAYED = { isBye: false, status: { in: ['LIVE' as const, 'COMPLETED' as const] } };
const DRAW_ALGORITHM = `${SEEDED_RNG_ALGORITHM}+fisher-yates`;

const isPlayed = (m: EngineMatch) => !m.isBye && m.status !== 'SCHEDULED';

/**
 * Dono de grupos, partidas e campeão. Carrega o estado do banco com o torneio travado, chama as
 * funções puras de `domain/` e grava a diferença na mesma transação.
 */
@Injectable()
export class TournamentEngineService {
  private readonly logger = new Logger(TournamentEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly random: RandomSource,
  ) {}

  /**
   * Apaga a tabela gerada (partidas e grupos) e o campeão. Quem chama garante, dentro da
   * mesma transação, que nenhuma partida foi jogada.
   */
  async resetBracket(tx: Db, tournamentId: string): Promise<void> {
    await tx.match.deleteMany({ where: { tournamentId } });
    await tx.tournamentGroup.deleteMany({ where: { tournamentId } });
    await tx.tournament.update({ where: { id: tournamentId }, data: { championEntryId: null } });
  }

  /** Partidas já em andamento ou encerradas (BYE não conta: é criado encerrado). */
  playedMatches(db: Db, tournamentId: string): Promise<number> {
    return db.match.count({ where: { tournamentId, ...PLAYED } });
  }

  /** Fase de grupos (porta de buildGroups + buildGroupMatches); apaga a tabela anterior. */
  async generateGroups(actor: AuthUser, tournamentId: string, force: boolean): Promise<void> {
    const seed = this.random.seed();
    await this.prisma.$transaction(async (tx) => {
      const tournament = await this.loadForTable(tx, tournamentId);
      if (!isGroupsStructure(tournament.structure)) {
        throw new AppException(Errors.ENGINE_NOT_GROUPS_STRUCTURE);
      }
      const discarded = await this.assertRegenerable(tx, tournamentId, force);
      const entries = await this.participants(tx, tournament);
      const groupCount = resolveGroupCount(entries.length, tournament.groupCount);
      const groups = runEngine(() =>
        generateGroups(
          entries.map((e) => e.id),
          groupCount,
          seededRandom(seed),
        ),
      );
      const formats = resolvePhaseFormats(tournament);
      const matches = generateGroupMatches(groups, formats.groups, {
        schedule: this.schedule(tournament),
      });

      await this.resetBracket(tx, tournamentId);
      const groupIds = new Map<string, string>();
      for (const group of groups) {
        const created = await tx.tournamentGroup.create({
          data: {
            tournamentId,
            name: group.name,
            order: group.order,
            teams: { create: group.entryIds.map((entryId) => ({ entryId })) },
          },
          select: { id: true },
        });
        groupIds.set(group.id, created.id);
      }
      await this.createMatches(tx, tournamentId, matches, groupIds);
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.groups_generated',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: {
          seed,
          algorithm: DRAW_ALGORITHM,
          force,
          discardedPlayedMatches: discarded,
          entries: entries.map((e) => e.id),
          groups: groups.map((g) => ({ name: g.name, entryIds: g.entryIds })),
        },
      });
    });
    this.logger.log({ tournamentId, actorId: actor.id, force }, 'Fase de grupos gerada');
  }

  /**
   * Chave mata-mata. Sem grupos: inscrições confirmadas (seeds primeiro, o resto sorteado).
   * Com grupos: classificados pela classificação final dos grupos.
   */
  async generateBracket(actor: AuthUser, tournamentId: string, force: boolean): Promise<void> {
    const seed = this.random.seed();
    await this.prisma.$transaction(async (tx) => {
      const tournament = await this.loadForTable(tx, tournamentId);
      let participants: string[];
      let discarded: number;

      if (isGroupsStructure(tournament.structure)) {
        const state = await this.loadState(tx, tournamentId);
        if (!state.some((m) => m.stage === 'GROUP')) {
          throw new AppException(Errors.ENGINE_GROUPS_MISSING);
        }
        if (!isGroupStageComplete(state)) throw new AppException(Errors.ENGINE_GROUPS_INCOMPLETE);
        discarded = bracketMatches(state).filter(isPlayed).length;
        if (discarded > 0 && !force) throw new AppException(Errors.ENGINE_HAS_PLAYED_MATCHES);
        participants = await this.qualifiers(tx, tournament, state);
        await tx.match.deleteMany({ where: { tournamentId, stage: 'BRACKET' } });
        await tx.tournament.update({
          where: { id: tournamentId },
          data: { championEntryId: null },
        });
        await this.createKnockout(tx, tournament, participants, state);
      } else {
        discarded = await this.assertRegenerable(tx, tournamentId, force);
        const entries = await this.participants(tx, tournament);
        participants = seedOrder(entries, seededRandom(seed));
        await this.resetBracket(tx, tournamentId);
        await this.createKnockout(tx, tournament, participants, []);
      }

      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.bracket_generated',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: {
          seed,
          algorithm: DRAW_ALGORITHM,
          force,
          discardedPlayedMatches: discarded,
          participants,
        },
      });
    });
    this.logger.log({ tournamentId, actorId: actor.id, force }, 'Chave mata-mata gerada');
  }

  /**
   * Lança (ou corrige) o resultado: valida contra o formato, avança vencedor/perdedor, gera o
   * mata-mata quando a fase de grupos termina e encerra o torneio quando a chave fica completa.
   */
  async setResult(
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
    input: MatchResultInput,
  ): Promise<void> {
    await this.prisma.$transaction((tx) =>
      this.setResultInTransaction(tx, actor, tournamentId, matchId, input),
    );
    this.logger.log({ tournamentId, matchId, actorId: actor.id }, 'Placar lançado');
  }

  /** Mesmo que setResult, dentro de uma transação já aberta (ex.: placar por mapa). */
  async setResultInTransaction(
    tx: Db,
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
    input: MatchResultInput,
  ): Promise<void> {
    const tournament = await this.loadForResult(tx, tournamentId);
    const state = await this.stateWithoutStaleKnockout(tx, tournamentId, matchId);
    const result = runEngine(() => applyMatchResult(state, matchId, input, this.clock.now()));
    await this.persist(tx, state, result.matches);

    if (
      isGroupsStructure(tournament.structure) &&
      isGroupStageComplete(result.matches) &&
      bracketMatches(result.matches).length === 0
    ) {
      const participants = await this.qualifiers(tx, tournament, result.matches);
      await this.createKnockout(tx, tournament, participants, result.matches);
    }

    const match = result.matches.find((m) => m.id === matchId)!;
    await audit(tx, {
      actorId: actor.id,
      action: 'match.result_set',
      entity: 'Match',
      entityId: matchId,
      metadata: {
        tournamentId,
        team1Score: match.team1Score,
        team2Score: match.team2Score,
        winnerEntryId: match.winner,
        wo: match.wo,
      },
    });
    await this.syncChampion(tx, actor, tournament);
  }

  /** Desfaz o resultado, se as partidas seguintes ainda não foram jogadas. */
  async reopen(actor: AuthUser, tournamentId: string, matchId: string): Promise<void> {
    await this.prisma.$transaction((tx) =>
      this.reopenInTransaction(tx, actor, tournamentId, matchId),
    );
    this.logger.log({ tournamentId, matchId, actorId: actor.id }, 'Partida reaberta');
  }

  async reopenInTransaction(
    tx: Db,
    actor: AuthUser,
    tournamentId: string,
    matchId: string,
  ): Promise<void> {
    const tournament = await this.loadForResult(tx, tournamentId);
    const state = await this.stateWithoutStaleKnockout(tx, tournamentId, matchId);
    const result = runEngine(() => reopenMatch(state, matchId));
    await this.persist(tx, state, result.matches);
    await audit(tx, {
      actorId: actor.id,
      action: 'match.reopened',
      entity: 'Match',
      entityId: matchId,
      metadata: { tournamentId },
    });
    await this.syncChampion(tx, actor, tournament);
  }

  // -------------------------------------------------------------------------------------

  private async lockAndLoad(tx: Db, tournamentId: string): Promise<Tournament> {
    await lockTournament(tx, tournamentId);
    const tournament = await tx.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament) throw new AppException(Errors.TOURNAMENT_NOT_FOUND);
    return tournament;
  }

  private async loadForTable(tx: Db, tournamentId: string): Promise<Tournament> {
    const tournament = await this.lockAndLoad(tx, tournamentId);
    if (tournament.status !== 'open' && tournament.status !== 'active') {
      throw new AppException(Errors.ENGINE_TABLE_LOCKED);
    }
    return tournament;
  }

  /** Resultados só com o torneio em andamento (ou encerrado, para correções). */
  private async loadForResult(tx: Db, tournamentId: string): Promise<Tournament> {
    const tournament = await this.lockAndLoad(tx, tournamentId);
    if (tournament.status !== 'active' && tournament.status !== 'finished') {
      throw new AppException(Errors.MATCH_TOURNAMENT_NOT_ACTIVE);
    }
    return tournament;
  }

  private async loadState(tx: Db, tournamentId: string): Promise<EngineMatch[]> {
    const rows = await tx.match.findMany({
      where: { tournamentId },
      orderBy: { matchNumber: 'asc' },
    });
    return rows.map(toEngineMatch);
  }

  /**
   * Mexer numa partida de grupo invalida o mata-mata gerado a partir da classificação: ele é
   * apagado (e regerado quando os grupos terminarem), desde que nenhuma partida dele foi jogada.
   */
  private async stateWithoutStaleKnockout(
    tx: Db,
    tournamentId: string,
    matchId: string,
  ): Promise<EngineMatch[]> {
    const state = await this.loadState(tx, tournamentId);
    const target = state.find((m) => m.id === matchId);
    if (!target) throw new AppException(Errors.MATCH_NOT_FOUND);
    const knockout = bracketMatches(state);
    if (target.stage !== 'GROUP' || knockout.length === 0) return state;
    if (knockout.some(isPlayed)) throw new AppException(Errors.ENGINE_KNOCKOUT_LOCKED);
    await tx.match.deleteMany({ where: { tournamentId, stage: 'BRACKET' } });
    return state.filter((m) => m.stage === 'GROUP');
  }

  /** Bloqueia regerar com partidas jogadas, salvo `force`; devolve quantas serão descartadas. */
  private async assertRegenerable(tx: Db, tournamentId: string, force: boolean): Promise<number> {
    const played = await this.playedMatches(tx, tournamentId);
    if (played > 0 && !force) throw new AppException(Errors.ENGINE_HAS_PLAYED_MATCHES);
    return played;
  }

  /** Inscrições confirmadas, em ordem estável (a mesma semente reproduz o sorteio). */
  private async participants(tx: Db, tournament: Tournament) {
    const entries = await tx.tournamentTeamEntry.findMany({
      where: { tournamentId: tournament.id, confirmed: true },
      orderBy: [{ registeredAt: 'asc' }, { id: 'asc' }],
      select: { id: true, seed: true },
    });
    if (entries.length === 0 && isMixStructure(tournament.structure)) {
      throw new AppException(Errors.ENGINE_MIX_NOT_DRAWN);
    }
    if (entries.length < 2) throw new AppException(Errors.TOURNAMENT_NOT_ENOUGH_TEAMS);
    return entries;
  }

  private async groupPositions(
    tx: Db,
    tournament: Tournament,
    state: readonly EngineMatch[],
  ): Promise<GroupPositions[]> {
    const groups = await tx.tournamentGroup.findMany({
      where: { tournamentId: tournament.id },
      orderBy: { order: 'asc' },
      include: { teams: { include: { entry: { select: entryDisplaySelect } } } },
    });
    return groups.map((group) => ({
      order: group.order,
      ranking: computeGroupStandings(
        group.teams.map((gt) => ({ entryId: gt.entryId, name: entryDisplay(gt.entry).name })),
        state.filter((m) => m.groupId === group.id).map(toStandingMatch),
        tournament.qualifyPerGroup ?? DEFAULT_QUALIFY_PER_GROUP,
      ).map((row) => row.entryId),
    }));
  }

  private async qualifiers(tx: Db, tournament: Tournament, state: readonly EngineMatch[]) {
    const positions = await this.groupPositions(tx, tournament, state);
    return groupQualifiers(
      positions,
      Math.max(1, tournament.qualifyPerGroup ?? DEFAULT_QUALIFY_PER_GROUP),
      MAX_BRACKET_TEAMS,
    );
  }

  private schedule(tournament: Tournament): ScheduleOptions {
    return { startDate: tournament.startDate, utcOffsetHours: SAO_PAULO_OFFSET_HOURS };
  }

  private async createKnockout(
    tx: Db,
    tournament: Tournament,
    participants: string[],
    existing: readonly EngineMatch[],
  ): Promise<void> {
    const lastNumber = Math.max(0, ...existing.map((m) => m.matchNumber));
    const bracket = runEngine(() =>
      generateKnockoutBracket(participants, {
        structure: tournament.structure,
        formats: resolvePhaseFormats(tournament),
        firstMatchNumber: lastNumber + 1,
        schedule: this.schedule(tournament),
      }),
    );
    await this.createMatches(tx, tournament.id, bracket, new Map());
  }

  /** Cria as partidas e, numa segunda passada, liga next/loserNext pelos IDs do banco. */
  private async createMatches(
    tx: Db,
    tournamentId: string,
    matches: readonly EngineMatch[],
    groupIds: Map<string, string>,
  ): Promise<void> {
    const ids = new Map<string, string>();
    for (const match of matches) {
      const groupId = match.groupId ? (groupIds.get(match.groupId) ?? null) : null;
      const row = await tx.match.create({
        data: createMatchData(tournamentId, match, groupId),
        select: { id: true },
      });
      ids.set(match.id, row.id);
    }
    for (const match of matches) {
      if (!match.next && !match.loserNext) continue;
      await tx.match.update({
        where: { id: ids.get(match.id)! },
        data: {
          nextMatchId: match.next ? ids.get(match.next.matchId)! : null,
          nextMatchSlot: match.next?.slot ?? null,
          loserNextMatchId: match.loserNext ? ids.get(match.loserNext.matchId)! : null,
          loserNextMatchSlot: match.loserNext?.slot ?? null,
        },
      });
    }
  }

  private async persist(
    tx: Db,
    before: readonly EngineMatch[],
    after: readonly EngineMatch[],
  ): Promise<void> {
    const previous = new Map(before.map((m) => [m.id, m]));
    for (const match of after) {
      const old = previous.get(match.id);
      if (old && !stateChanged(old, match)) continue;
      await tx.match.update({
        where: { id: match.id },
        data: { ...matchStateData(match), version: { increment: 1 } },
      });
    }
  }

  /**
   * Com a chave completa: torneio `finished`, campeão e TournamentResult (colocação, faixa e
   * pontos). Se uma correção desfaz o campeão, o torneio volta para `active`.
   */
  private async syncChampion(tx: Db, actor: AuthUser, tournament: Tournament): Promise<void> {
    const state = await this.loadState(tx, tournament.id);
    const champion = bracketChampion(state);

    if (!champion) {
      if (tournament.status !== 'finished') return;
      await tx.tournamentResult.deleteMany({ where: { tournamentId: tournament.id } });
      await tx.tournament.update({
        where: { id: tournament.id },
        data: { status: 'active', championEntryId: null },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.reopened',
        entity: 'Tournament',
        entityId: tournament.id,
        metadata: { previousChampionEntryId: tournament.championEntryId },
      });
      this.logger.log({ tournamentId: tournament.id }, 'Torneio reaberto por correção');
      return;
    }

    const positions = isGroupsStructure(tournament.structure)
      ? await this.groupPositions(tx, tournament, state)
      : [];
    const placements = computeFinalPlacements({ matches: state, groups: positions }) ?? [];
    const tiers = await tx.tournamentPrizeTier.findMany({
      where: { tournamentId: tournament.id },
      select: { id: true, fromPlace: true, toPlace: true, points: true },
    });
    const results = applyPrizeTiers(placements, tiers);

    await tx.tournamentResult.deleteMany({ where: { tournamentId: tournament.id } });
    await tx.tournamentResult.createMany({
      data: results.map((r) => ({
        tournamentId: tournament.id,
        entryId: r.entryId,
        placement: r.placement,
        prizeTierId: r.prizeTierId,
        points: r.points,
      })),
    });
    await tx.tournament.update({
      where: { id: tournament.id },
      data: { status: 'finished', championEntryId: champion },
    });
    await audit(tx, {
      actorId: actor.id,
      action: 'tournament.finished',
      entity: 'Tournament',
      entityId: tournament.id,
      metadata: { championEntryId: champion, results: results.map((r) => ({ ...r })) },
    });
    this.logger.log({ tournamentId: tournament.id, champion }, 'Torneio encerrado');
  }
}
