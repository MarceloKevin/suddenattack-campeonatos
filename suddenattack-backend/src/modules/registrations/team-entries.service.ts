import { Injectable } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { Clock } from '../../common/clock/clock';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { activeMembershipOf, assertCaptain, findActiveTeam } from '../teams/team-rules';
import { isMixStructure } from '../tournaments/domain/tournament-settings';
import type { TeamEntryView } from '../tournaments/dto/tournament.dto';
import { teamEntryInclude, toTeamEntry } from '../tournaments/tournament.mapper';
import type { LockedTournament } from '../tournaments/tournament-lock';
import { assertEntryRoster } from './domain/entry-roster';
import { assertRegistrationsEditable, loadTournamentForUpdate } from './registration-rules';

type Db = Prisma.TransactionClient;

export interface TeamRoster {
  lineupPlayerIds: string[];
  reservePlayerIds: string[];
}

/** Inscrição de times (registerTeamForTournament do frontend), sempre pelo capitão. */
@Injectable()
export class TeamEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** Inscreve o time do capitão ou, se já inscrito, substitui a escalação. */
  register(
    actor: AuthUser,
    tournamentId: string,
    roster: TeamRoster,
  ): Promise<{ entry: TeamEntryView; created: boolean }> {
    const { lineupPlayerIds: lineup, reservePlayerIds: reserves } = roster;
    return this.prisma.$transaction(async (tx) => {
      const tournament = await loadTournamentForUpdate(tx, tournamentId, actor);
      assertOpenTeamTournament(tournament);
      const team = await this.captainTeam(tx, actor, 'inscrever o time em torneios');

      assertEntryRoster(lineup, reserves);
      const selected = [...lineup, ...reserves];
      const members = await tx.teamMembership.count({
        where: { teamId: team.id, leftAt: null, userId: { in: selected } },
      });
      if (members !== selected.length) throw new AppException(Errors.REGISTRATION_INVALID_PLAYERS);

      const existing = await tx.tournamentTeamEntry.findUnique({
        where: { tournamentId_teamId: { tournamentId, teamId: team.id } },
        select: { id: true },
      });
      const conflict = await tx.tournamentEntryPlayer.findFirst({
        where: {
          tournamentId,
          userId: { in: selected },
          ...(existing ? { entryId: { not: existing.id } } : {}),
        },
        select: { user: { select: { nickname: true } } },
      });
      if (conflict) {
        throw new AppException(Errors.REGISTRATION_PLAYER_IN_OTHER_ENTRY(conflict.user.nickname));
      }

      let entryId: string;
      if (existing) {
        entryId = existing.id;
        await tx.tournamentEntryPlayer.deleteMany({ where: { entryId } });
      } else {
        await assertTeamSlotAvailable(tx, tournament);
        const created = await tx.tournamentTeamEntry.create({
          data: { tournamentId, teamId: team.id, registeredAt: this.clock.now() },
          select: { id: true },
        });
        entryId = created.id;
      }
      await tx.tournamentEntryPlayer.createMany({
        data: [
          ...lineup.map((userId) => ({ entryId, tournamentId, userId, slot: 'LINEUP' as const })),
          ...reserves.map((userId) => ({
            entryId,
            tournamentId,
            userId,
            slot: 'RESERVA' as const,
          })),
        ],
      });
      await audit(tx, {
        actorId: actor.id,
        action: existing ? 'tournament_entry.lineup_updated' : 'tournament_entry.registered',
        entity: 'TournamentTeamEntry',
        entityId: entryId,
        metadata: { tournamentId, teamId: team.id, lineup, reserves },
      });

      return { entry: await this.view(tx, entryId), created: !existing };
    });
  }

  /** O capitão retira a inscrição enquanto ela ainda não foi confirmada. */
  async withdraw(actor: AuthUser, tournamentId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const tournament = await loadTournamentForUpdate(tx, tournamentId, actor);
      assertOpenTeamTournament(tournament);
      const team = await this.captainTeam(tx, actor, 'cancelar a inscrição do time');

      const entry = await tx.tournamentTeamEntry.findUnique({
        where: { tournamentId_teamId: { tournamentId, teamId: team.id } },
        select: { id: true, confirmed: true },
      });
      if (!entry) throw new AppException(Errors.REGISTRATION_NOT_FOUND);
      if (entry.confirmed) throw new AppException(Errors.REGISTRATION_ALREADY_CONFIRMED);

      await tx.tournamentTeamEntry.delete({ where: { id: entry.id } });
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament_entry.withdrawn',
        entity: 'TournamentTeamEntry',
        entityId: entry.id,
        metadata: { tournamentId, teamId: team.id },
      });
    });
  }

  /** Admin confirma/desconfirma e define a seed, respeitando maxTeams. */
  update(
    actor: AuthUser,
    tournamentId: string,
    entryId: string,
    dto: { confirmed?: boolean; seed?: number | null },
  ): Promise<TeamEntryView> {
    return this.prisma.$transaction(async (tx) => {
      const tournament = await loadTournamentForUpdate(tx, tournamentId, actor);
      const entry = await tx.tournamentTeamEntry.findFirst({
        where: { id: entryId, tournamentId },
        select: { id: true, confirmed: true, seed: true, isMixTeam: true },
      });
      if (!entry) throw new AppException(Errors.REGISTRATION_ENTRY_NOT_FOUND);
      assertRegistrationsEditable(tournament);

      const data: { confirmed?: boolean; seed?: number | null } = {};
      if (dto.confirmed !== undefined && dto.confirmed !== entry.confirmed) {
        if (entry.isMixTeam) throw new AppException(Errors.REGISTRATION_MIX_TEAM);
        if (dto.confirmed) {
          await assertTeamSlotAvailable(tx, tournament);
        } else {
          const matches = await tx.match.count({
            where: { OR: [{ team1EntryId: entry.id }, { team2EntryId: entry.id }] },
          });
          const groups = await tx.tournamentGroupTeam.count({ where: { entryId: entry.id } });
          if (matches + groups > 0) throw new AppException(Errors.REGISTRATION_IN_BRACKET);
        }
        data.confirmed = dto.confirmed;
      }
      if (dto.seed !== undefined && dto.seed !== entry.seed) {
        if (dto.seed !== null) {
          const taken = await tx.tournamentTeamEntry.findFirst({
            where: { tournamentId, seed: dto.seed, id: { not: entry.id } },
            select: { id: true },
          });
          if (taken) throw new AppException(Errors.REGISTRATION_SEED_TAKEN(dto.seed));
        }
        data.seed = dto.seed;
      }

      if (Object.keys(data).length > 0) {
        await tx.tournamentTeamEntry.update({ where: { id: entry.id }, data });
        await audit(tx, {
          actorId: actor.id,
          action:
            data.confirmed === undefined
              ? 'tournament_entry.updated'
              : data.confirmed
                ? 'tournament_entry.confirmed'
                : 'tournament_entry.unconfirmed',
          entity: 'TournamentTeamEntry',
          entityId: entry.id,
          metadata: { tournamentId, ...data },
        });
      }
      return this.view(tx, entry.id);
    });
  }

  private async captainTeam(tx: Db, actor: AuthUser, action: string) {
    const membership = await activeMembershipOf(tx, actor.id);
    if (!membership) throw new AppException(Errors.REGISTRATION_REQUIRES_TEAM);
    const team = await findActiveTeam(tx, membership.teamId);
    assertCaptain(team, actor.id, action);
    return team;
  }

  private async view(tx: Db, entryId: string): Promise<TeamEntryView> {
    const entry = await tx.tournamentTeamEntry.findUniqueOrThrow({
      where: { id: entryId },
      include: teamEntryInclude,
    });
    return toTeamEntry(entry);
  }
}

function assertOpenTeamTournament(tournament: LockedTournament): void {
  if (isMixStructure(tournament.structure)) throw new AppException(Errors.TOURNAMENT_IS_MIX);
  if (tournament.status !== 'open') {
    throw new AppException(Errors.TOURNAMENT_REGISTRATION_CLOSED);
  }
}

async function assertTeamSlotAvailable(tx: Db, tournament: LockedTournament): Promise<void> {
  const confirmed = await tx.tournamentTeamEntry.count({
    where: { tournamentId: tournament.id, isMixTeam: false, confirmed: true },
  });
  if (confirmed >= tournament.maxTeams) throw new AppException(Errors.TOURNAMENT_TEAMS_LIMIT);
}
