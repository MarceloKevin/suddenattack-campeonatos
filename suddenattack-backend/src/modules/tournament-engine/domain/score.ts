import { EngineError, type MatchFormat, type MatchSlot } from './types';

export const MAX_SCORE = 99;

/** Mapas que o vencedor precisa ganhar em cada formato (MD1 = placar em rounds, livre). */
export const MAPS_TO_WIN: Record<MatchFormat, number | null> = { MD1: null, MD3: 2, MD5: 3 };

export interface ResultInput {
  score1: number;
  score2: number;
  winner: MatchSlot;
  wo?: boolean;
}

/**
 * Valida o placar contra o formato e devolve o placar a gravar.
 * - W.O.: como no protótipo, vencedor fica com max(placar, 1) e perdedor com 0.
 * - Sem W.O.: não há empate e o vencedor informado precisa ter o placar maior.
 * - MD1: placar livre (rounds, ex.: 13 × 7). MD3/MD5: placar em mapas — o vencedor tem
 *   exatamente 2/3 e o perdedor menos que isso (os placares dos mocks: 2 × 1, 3 × 1).
 */
export function normalizeScore(
  format: MatchFormat,
  input: ResultInput,
): { team1Score: number; team2Score: number } {
  const { score1, score2, winner, wo } = input;
  for (const score of [score1, score2]) {
    if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) {
      throw new EngineError('MATCH_INVALID_SCORE', { format });
    }
  }
  if (wo) {
    return winner === 'TEAM1'
      ? { team1Score: Math.max(score1, 1), team2Score: 0 }
      : { team1Score: 0, team2Score: Math.max(score2, 1) };
  }
  if (score1 === score2) throw new EngineError('MATCH_DRAW_NOT_ALLOWED');
  const [winnerScore, loserScore] = winner === 'TEAM1' ? [score1, score2] : [score2, score1];
  if (winnerScore < loserScore) throw new EngineError('MATCH_WINNER_MISMATCH');

  const maps = MAPS_TO_WIN[format];
  if (maps !== null && (winnerScore !== maps || loserScore >= maps)) {
    throw new EngineError('MATCH_INVALID_SCORE', { format });
  }
  return { team1Score: score1, team2Score: score2 };
}
