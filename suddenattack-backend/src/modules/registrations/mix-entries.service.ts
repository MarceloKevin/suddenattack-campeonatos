import { Injectable, Logger } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { Clock } from '../../common/clock/clock';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { RandomSource } from '../../common/random/random';
import { SEEDED_RNG_ALGORITHM, seededRandom } from '../../common/random/seeded-rng';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { userRefSelect } from '../teams/team.mapper';
import { drawMixTeams } from '../tournament-engine/domain/mix-draw';
import { TournamentEngineService } from '../tournament-engine/tournament-engine.service';
import {
  isMixStructure,
  MIX_MIN_PLAYERS,
  mixMaxPlayers,
} from '../tournaments/domain/tournament-settings';
import type { PlayerEntryView } from '../tournaments/dto/tournament.dto';
import {
  playerEntryInclude,
  teamEntryInclude,
  toPlayerEntry,
  toTeamEntry,
} from '../tournaments/tournament.mapper';
import type { LockedTournament } from '../tournaments/tournament-lock';
import type { MixDrawResultView } from './dto/registration.dto';
import { assertRegistrationsEditable, loadTournamentForUpdate } from './registration-rules';

type Db = Prisma.TransactionClient;

const DRAW_ALGORITHM = `${SEEDED_RNG_ALGORITHM}+fisher-yates`;

/** Inscrição individual no MIX, aprovação pelo admin e sorteio dos times. */
@Injectable()
export class MixEntriesService {
  private readonly logger = new Logger(MixEntriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly random: RandomSource,
    private readonly engine: TournamentEngineService,
  ) {}

  register(actor: AuthUser, tournamentId: string): Promise<PlayerEntryView> {
    return this.prisma.$transaction(async (tx) => {
      const tournament = await loadTournamentForUpdate(tx, tournamentId, actor);
      assertMix(tournament);
      if (tournament.status !== 'open') {
        throw new AppException(Errors.TOURNAMENT_REGISTRATION_CLOSED);
      }
      const existing = await tx.tournamentPlayerEntry.findUnique({
        where: { tournamentId_userId: { tournamentId, userId: actor.id } },
        select: { userId: true },
      });
      if (existing) throw new AppException(Errors.MIX_ALREADY_REGISTERED);
      if ((await approvedCount(tx, tournamentId)) >= mixMaxPlayers(tournament)) {
        throw new AppException(Errors.MIX_PLAYERS_LIMIT);
      }

      const entry = await tx.tournamentPlayerEntry.create({
        data: { tournamentId, userId: actor.id, registeredAt: this.clock.now() },
        include: playerEntryInclude,
      });
      return toPlayerEntry(entry);
    });
  }

  /** Sair do MIX só antes de ser sorteado para um time. */
  async cancel(actor: AuthUser, tournamentId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const tournament = await loadTournamentForUpdate(tx, tournamentId, actor);
      assertMix(tournament);
      const entry = await tx.tournamentPlayerEntry.findUnique({
        where: { tournamentId_userId: { tournamentId, userId: actor.id } },
        select: { mixTeamEntryId: true },
      });
      if (!entry) throw new AppException(Errors.MIX_NOT_REGISTERED);
      if (entry.mixTeamEntryId) throw new AppException(Errors.MIX_ALREADY_DRAWN);
      assertRegistrationsEditable(tournament);

      await tx.tournamentPlayerEntry.delete({
        where: { tournamentId_userId: { tournamentId, userId: actor.id } },
      });
    });
  }

  /** Admin aprova (até o limite do MIX) ou desaprova; desaprovar tira o jogador do time sorteado. */
  update(
    actor: AuthUser,
    tournamentId: string,
    userId: string,
    confirmed: boolean,
  ): Promise<PlayerEntryView> {
    return this.prisma.$transaction(async (tx) => {
      const tournament = await loadTournamentForUpdate(tx, tournamentId, actor);
      assertMix(tournament);
      const where = { tournamentId_userId: { tournamentId, userId } };
      const entry = await tx.tournamentPlayerEntry.findUnique({
        where,
        include: playerEntryInclude,
      });
      if (!entry) throw new AppException(Errors.MIX_PLAYER_NOT_FOUND);
      assertRegistrationsEditable(tournament);
      if (entry.confirmed === confirmed) return toPlayerEntry(entry);

      const max = mixMaxPlayers(tournament);
      if (confirmed && (await approvedCount(tx, tournamentId)) >= max) {
        throw new AppException(Errors.MIX_APPROVED_LIMIT(max));
      }
      const updated = await tx.tournamentPlayerEntry.update({
        where,
        data: { confirmed, ...(confirmed ? {} : { mixTeamEntryId: null }) },
        include: playerEntryInclude,
      });
      await audit(tx, {
        actorId: actor.id,
        action: confirmed ? 'tournament_player.approved' : 'tournament_player.unapproved',
        entity: 'TournamentPlayerEntry',
        entityId: `${tournamentId}:${userId}`,
        metadata: {
          tournamentId,
          userId,
          ...(entry.mixTeamEntryId && !confirmed ? { removedFromTeam: entry.mixTeamEntryId } : {}),
        },
      });
      return toPlayerEntry(updated);
    });
  }

  /**
   * Sorteia times de 5 entre os aprovados (drawMixTeams do frontend). Substitui os times MIX
   * anteriores e apaga a chave ainda não jogada. A semente vem do CSPRNG e fica no AuditLog,
   * junto com a lista de entrada, para que o sorteio possa ser reproduzido.
   */
  async draw(actor: AuthUser, tournamentId: string): Promise<MixDrawResultView> {
    const seed = this.random.seed();
    const result = await this.prisma.$transaction(async (tx) => {
      const tournament = await loadTournamentForUpdate(tx, tournamentId, actor);
      if (!isMixStructure(tournament.structure)) throw new AppException(Errors.MIX_DRAW_NOT_MIX);
      if (tournament.status === 'finished') throw new AppException(Errors.REGISTRATION_LOCKED);
      if ((await this.engine.playedMatches(tx, tournamentId)) > 0) {
        throw new AppException(Errors.MIX_DRAW_LOCKED);
      }

      const approved = await tx.tournamentPlayerEntry.findMany({
        where: { tournamentId, confirmed: true },
        orderBy: [{ registeredAt: 'asc' }, { userId: 'asc' }],
        select: { userId: true },
      });
      if (approved.length < MIX_MIN_PLAYERS) {
        throw new AppException(Errors.MIX_NOT_ENOUGH_PLAYERS(MIX_MIN_PLAYERS));
      }
      const players = approved.map((p) => p.userId);
      const drawn = drawMixTeams(players, seededRandom(seed));

      await this.engine.resetBracket(tx, tournamentId);
      await tx.tournamentPlayerEntry.updateMany({
        where: { tournamentId },
        data: { mixTeamEntryId: null },
      });
      await tx.tournamentTeamEntry.deleteMany({ where: { tournamentId, isMixTeam: true } });

      const now = this.clock.now();
      const entryIds: string[] = [];
      for (const [index, members] of drawn.teams.entries()) {
        const entry = await tx.tournamentTeamEntry.create({
          data: {
            tournamentId,
            teamId: null,
            isMixTeam: true,
            seed: index + 1,
            confirmed: true,
            registeredAt: now,
          },
          select: { id: true },
        });
        await tx.tournamentPlayerEntry.updateMany({
          where: { tournamentId, userId: { in: members } },
          data: { mixTeamEntryId: entry.id },
        });
        entryIds.push(entry.id);
      }

      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.mix_drawn',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: {
          seed,
          algorithm: DRAW_ALGORITHM,
          players,
          teams: drawn.teams,
          leftOut: drawn.leftOut,
        },
      });
      return this.drawView(tx, tournament, entryIds, drawn.leftOut, seed);
    });

    this.logger.log(
      { tournamentId, actorId: actor.id, teams: result.teamCount, leftOut: result.leftOut },
      'Times do MIX sorteados',
    );
    return result;
  }

  private async drawView(
    tx: Db,
    tournament: LockedTournament,
    entryIds: string[],
    leftOut: string[],
    seed: string,
  ): Promise<MixDrawResultView> {
    const teams = await tx.tournamentTeamEntry.findMany({
      where: { tournamentId: tournament.id, id: { in: entryIds } },
      orderBy: { seed: 'asc' },
      include: teamEntryInclude,
    });
    const leftOutUsers = await tx.user.findMany({
      where: { id: { in: leftOut } },
      select: userRefSelect,
    });
    const byId = new Map(leftOutUsers.map((u) => [u.id, u]));
    return {
      teamCount: teams.length,
      leftOut: leftOut.length,
      leftOutPlayers: leftOut.flatMap((id) => {
        const user = byId.get(id);
        return user ? [user] : [];
      }),
      seed,
      teams: teams.map(toTeamEntry),
    };
  }
}

function assertMix(tournament: LockedTournament): void {
  if (!isMixStructure(tournament.structure)) throw new AppException(Errors.TOURNAMENT_NOT_MIX);
}

const approvedCount = (tx: Db, tournamentId: string) =>
  tx.tournamentPlayerEntry.count({ where: { tournamentId, confirmed: true } });
