import type { AuthUser } from '../../common/auth/auth-user';
import { isAdminUserType } from '../../common/auth/user-type';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import type { Prisma } from '../../generated/prisma/client';
import type { ViewerContext } from './domain/match-permissions';
import type { Slot } from './domain/match-rules';

type Db = Prisma.TransactionClient;

/** O que define quem participa: capitão do time e jogadores escalados (ou sorteados no MIX). */
const participantEntrySelect = {
  id: true,
  team: { select: { captainId: true } },
  players: { select: { userId: true } },
  mixPlayers: { select: { userId: true } },
} satisfies Prisma.TournamentTeamEntrySelect;

export const matchContextSelect = {
  id: true,
  tournamentId: true,
  stage: true,
  status: true,
  format: true,
  isBye: true,
  team1EntryId: true,
  team2EntryId: true,
  adminCalledAt: true,
  adminCallResolvedAt: true,
  tournament: { select: { id: true, status: true } },
  team1Entry: { select: participantEntrySelect },
  team2Entry: { select: participantEntrySelect },
} satisfies Prisma.MatchSelect;

export type MatchContextRow = Prisma.MatchGetPayload<{ select: typeof matchContextSelect }>;

interface ParticipantEntry {
  team: { captainId: string } | null;
  players: { userId: string }[];
  mixPlayers: { userId: string }[];
}

const playsFor = (entry: ParticipantEntry | null, userId: string) =>
  Boolean(
    entry &&
    (entry.players.some((p) => p.userId === userId) ||
      entry.mixPlayers.some((p) => p.userId === userId)),
  );

/** Papel do usuário na partida (participante, capitão, admin). */
export function viewerContext(
  match: { team1Entry: ParticipantEntry | null; team2Entry: ParticipantEntry | null },
  viewer?: AuthUser,
): ViewerContext {
  if (!viewer) return { isAdmin: false, playerSlot: null, captainSlot: null };
  const slotWhere = (test: (entry: ParticipantEntry | null) => boolean): Slot | null =>
    test(match.team1Entry) ? 'TEAM1' : test(match.team2Entry) ? 'TEAM2' : null;
  return {
    isAdmin: isAdminUserType(viewer.userType),
    playerSlot: slotWhere((entry) => playsFor(entry, viewer.id)),
    captainSlot: slotWhere((entry) => entry?.team?.captainId === viewer.id),
  };
}

/** Partida do torneio; rascunhos só existem para admins. */
export async function loadMatchContext(
  db: Db,
  tournamentId: string,
  matchId: string,
  viewer?: AuthUser,
): Promise<MatchContextRow> {
  const match = await db.match.findFirst({
    where: { id: matchId, tournamentId },
    select: matchContextSelect,
  });
  const hidden =
    match?.tournament.status === 'draft' && !(viewer && isAdminUserType(viewer.userType));
  if (!match || hidden) throw new AppException(Errors.MATCH_NOT_FOUND);
  return match;
}

export function assertPlayable(match: {
  team1EntryId: string | null;
  team2EntryId: string | null;
  isBye: boolean;
}): void {
  if (match.isBye) throw new AppException(Errors.MATCH_IS_BYE);
  if (!match.team1EntryId || !match.team2EntryId) {
    throw new AppException(Errors.MATCH_TEAMS_UNDEFINED);
  }
}

/** Serializa escritas na mesma partida (veto entre os dois capitães). */
export async function lockMatch(tx: Db, matchId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE`;
}
