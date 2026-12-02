import type { Match, Prisma } from '../../generated/prisma/client';
import type { EngineMatch } from './domain/types';

export const toEngineMatch = (row: Match): EngineMatch => ({
  id: row.id,
  stage: row.stage,
  groupId: row.groupId,
  round: row.round,
  bracketSide: row.bracketSide,
  matchNumber: row.matchNumber,
  format: row.format,
  team1: row.team1EntryId,
  team2: row.team2EntryId,
  team1Score: row.team1Score,
  team2Score: row.team2Score,
  winner: row.winnerEntryId,
  status: row.status,
  wo: row.wo,
  isBye: row.isBye,
  scheduledAt: row.scheduledAt,
  completedAt: row.completedAt,
  next:
    row.nextMatchId && row.nextMatchSlot
      ? { matchId: row.nextMatchId, slot: row.nextMatchSlot }
      : null,
  loserNext:
    row.loserNextMatchId && row.loserNextMatchSlot
      ? { matchId: row.loserNextMatchId, slot: row.loserNextMatchSlot }
      : null,
});

/** Campos de estado que o engine altera (o grafo da chave só muda na geração). */
export const matchStateData = (m: EngineMatch) => ({
  team1EntryId: m.team1,
  team2EntryId: m.team2,
  team1Score: m.team1Score,
  team2Score: m.team2Score,
  winnerEntryId: m.winner,
  status: m.status,
  wo: m.wo,
  isBye: m.isBye,
  scheduledAt: m.scheduledAt,
  completedAt: m.completedAt,
});

const sameTime = (a: Date | null, b: Date | null) =>
  (a?.getTime() ?? null) === (b?.getTime() ?? null);

export function stateChanged(before: EngineMatch, after: EngineMatch): boolean {
  const a = matchStateData(before);
  const b = matchStateData(after);
  return (
    a.team1EntryId !== b.team1EntryId ||
    a.team2EntryId !== b.team2EntryId ||
    a.team1Score !== b.team1Score ||
    a.team2Score !== b.team2Score ||
    a.winnerEntryId !== b.winnerEntryId ||
    a.status !== b.status ||
    a.wo !== b.wo ||
    a.isBye !== b.isBye ||
    !sameTime(a.scheduledAt, b.scheduledAt) ||
    !sameTime(a.completedAt, b.completedAt)
  );
}

export const createMatchData = (
  tournamentId: string,
  m: EngineMatch,
  groupId: string | null,
): Prisma.MatchUncheckedCreateInput => ({
  tournamentId,
  stage: m.stage,
  groupId,
  round: m.round,
  bracketSide: m.bracketSide,
  matchNumber: m.matchNumber,
  format: m.format,
  ...matchStateData(m),
});
