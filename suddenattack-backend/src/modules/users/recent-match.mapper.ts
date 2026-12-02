import { entryDisplay, entryDisplaySelect } from '../../common/domain/tournament-entry';
import type { Prisma } from '../../generated/prisma/client';
import type { RecentMatch } from './dto/user.dto';

export const recentMatchSelect = {
  id: true,
  tournamentId: true,
  team1EntryId: true,
  team2EntryId: true,
  team1Score: true,
  team2Score: true,
  winnerEntryId: true,
  format: true,
  scheduledAt: true,
  completedAt: true,
  createdAt: true,
  tournament: { select: { name: true } },
  team1Entry: { select: entryDisplaySelect },
  team2Entry: { select: entryDisplaySelect },
  maps: {
    where: { status: 'PICKED' },
    orderBy: { order: 'asc' },
    select: { map: { select: { name: true } } },
  },
} satisfies Prisma.MatchSelect;

export type RecentMatchRow = Prisma.MatchGetPayload<{ select: typeof recentMatchSelect }>;

/**
 * Partida concluída na perspectiva do jogador (formato RecentMatch do frontend).
 * `myEntryIds` são as inscrições em que o jogador estava escalado.
 */
export function toRecentMatch(row: RecentMatchRow, myEntryIds: ReadonlySet<string>): RecentMatch {
  const isTeam1 = row.team1EntryId !== null && myEntryIds.has(row.team1EntryId);
  const myEntryId = isTeam1 ? row.team1EntryId : row.team2EntryId;
  const opponent = isTeam1 ? row.team2Entry : row.team1Entry;
  if (!opponent || !myEntryId) {
    throw new Error(`Partida ${row.id} não tem os dois lados definidos.`);
  }

  return {
    id: row.id,
    matchId: row.id,
    tournamentId: row.tournamentId,
    tournamentName: row.tournament.name,
    opponent: entryDisplay(opponent),
    result:
      row.winnerEntryId === null
        ? 'EMPATE'
        : row.winnerEntryId === myEntryId
          ? 'VITÓRIA'
          : 'DERROTA',
    myScore: isTeam1 ? row.team1Score : row.team2Score,
    opponentScore: isTeam1 ? row.team2Score : row.team1Score,
    map: row.maps.map((m) => m.map.name).join(' · ') || null,
    format: row.format,
    date: (row.scheduledAt ?? row.completedAt ?? row.createdAt).toISOString(),
    duration: null,
  };
}
