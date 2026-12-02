import {
  bracketChampion,
  hasBothTeams,
  indexById,
  loserOf,
  placeInSlot,
  resolveByes,
} from './bracket';
import { normalizeScore, type ResultInput } from './score';
import { EngineError, slotTeam, type EngineMatch, type MatchLink } from './types';

export interface MatchResultInput extends ResultInput {
  /** Data/hora do jogo; ausente mantém a agendada. */
  date?: Date | null;
}

export interface ProgressionResult {
  matches: EngineMatch[];
  /** Inscrição campeã, só quando a chave inteira terminou. */
  champion: string | null;
}

const findMatch = (matches: readonly EngineMatch[], matchId: string) => {
  const match = matches.find((m) => m.id === matchId);
  if (!match) throw new EngineError('MATCH_NOT_FOUND');
  return match;
};

/**
 * Porta de applyBracketMatchResult (bracketHelpers.ts), também para partidas de grupo: valida o
 * placar contra o formato, encerra a partida, leva o vencedor para `next` e o perdedor para
 * `loserNext` (dupla eliminação) e resolve os BYEs que isso destravar. Partida já encerrada é
 * corrigida: o resultado anterior é desfeito antes (só se as seguintes não foram jogadas).
 */
export function applyMatchResult(
  state: readonly EngineMatch[],
  matchId: string,
  input: MatchResultInput,
  now: Date,
): ProgressionResult {
  const original = findMatch(state, matchId);
  if (original.isBye) throw new EngineError('MATCH_IS_BYE');
  if (!hasBothTeams(original)) throw new EngineError('MATCH_TEAMS_UNDEFINED');

  const score = normalizeScore(original.format, input);
  let matches = original.status === 'COMPLETED' ? reopenMatch(state, matchId).matches : [...state];
  const index = indexById(matches);
  const at = index.get(matchId)!;
  const match = matches[at]!;
  const winner = slotTeam(match, input.winner)!;

  const completed: EngineMatch = {
    ...match,
    ...score,
    winner,
    status: 'COMPLETED',
    wo: Boolean(input.wo),
    scheduledAt: input.date ?? match.scheduledAt,
    completedAt: now,
  };
  matches[at] = completed;
  if (completed.next) placeInSlot(matches, index, completed.next, winner);
  const loser = loserOf(completed);
  if (completed.loserNext && loser) placeInSlot(matches, index, completed.loserNext, loser);

  matches = resolveByes(matches);
  return { matches, champion: bracketChampion(matches) };
}

/**
 * Desfaz o resultado de uma partida encerrada. Os times que ela mandou adiante saem das
 * partidas seguintes — permitido só se elas ainda não foram jogadas (BYEs automáticos que
 * dependiam deles são desfeitos em cascata).
 */
export function reopenMatch(state: readonly EngineMatch[], matchId: string): ProgressionResult {
  const match = findMatch(state, matchId);
  if (match.isBye) throw new EngineError('MATCH_IS_BYE');
  if (match.status !== 'COMPLETED') throw new EngineError('MATCH_NOT_COMPLETED');

  const matches = [...state];
  const index = indexById(matches);

  const withdraw = (link: MatchLink | null, entryId: string | null) => {
    if (!link || !entryId) return;
    const at = index.get(link.matchId);
    if (at === undefined) return;
    const target = matches[at]!;
    if (slotTeam(target, link.slot) !== entryId) return;
    if (target.status === 'LIVE' || (target.status === 'COMPLETED' && !target.isBye)) {
      throw new EngineError('MATCH_REOPEN_BLOCKED');
    }
    if (target.status === 'COMPLETED') {
      withdraw(target.next, target.winner);
      matches[at] = { ...matches[at]!, status: 'SCHEDULED', isBye: false, winner: null };
    }
    placeInSlot(matches, index, link, null);
  };

  withdraw(match.next, match.winner);
  withdraw(match.loserNext, loserOf(match));

  const at = index.get(matchId)!;
  matches[at] = {
    ...matches[at]!,
    status: 'SCHEDULED',
    winner: null,
    team1Score: 0,
    team2Score: 0,
    wo: false,
    completedAt: null,
  };
  const resolved = resolveByes(matches);
  return { matches: resolved, champion: bracketChampion(resolved) };
}
