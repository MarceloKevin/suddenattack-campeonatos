import type { WinnersBracket } from './single-elim';
import type { BracketRound, EngineMatch } from './types';

const LOSERS_ROUND_NAMES = ['LB_R1', 'LB_R2', 'LB_R3', 'LB_R4', 'LB_R5', 'LB_R6'] as const;

/** Porta de getLosersRoundSizes: size/4, size/4, size/8, size/8, …, 1, 1. */
export function losersRoundSizes(size: number): number[] {
  const rounds: number[] = [];
  for (let n = size / 4; n >= 1; n /= 2) rounds.push(n, n);
  return rounds;
}

/** Porta de losersRoundName: a última rodada é LB_FINAL. */
export function losersRoundName(index: number, total: number): BracketRound {
  if (index === total - 1) return 'LB_FINAL';
  return LOSERS_ROUND_NAMES[Math.min(index, LOSERS_ROUND_NAMES.length - 1)]!;
}

/**
 * Chave inferior + grande final, com o destino do perdedor definido na geração (no protótipo
 * ia para a "primeira vaga livre"):
 * - LB R1: perdedores da 1ª rodada superior, em pares;
 * - rodadas "de entrada" (LB R2, R4…): vencedor da rodada inferior anterior × perdedor da rodada
 *   superior seguinte, em ordem invertida para evitar revanche imediata;
 * - rodadas internas (LB R3, R5…): vencedores da rodada inferior anterior, em pares;
 * - LB_FINAL recebe o perdedor da final superior; os campeões das duas chaves vão para a
 *   grande final (superior = time 1, inferior = time 2).
 * Com 2 times não há chave inferior: o perdedor da final superior vai direto para a grande final.
 */
export function attachLosersBracket(
  winners: WinnersBracket,
  size: number,
  make: (round: BracketRound, indexInRound: number) => EngineMatch,
): { losers: EngineMatch[][]; grandFinal: EngineMatch } {
  const wbRounds = winners.rounds;
  const wbFinal = wbRounds[wbRounds.length - 1]![0]!;
  const sizes = size >= 4 ? losersRoundSizes(size) : [];
  const losers = sizes.map((count, t) =>
    Array.from({ length: count }, (_, i) => make(losersRoundName(t, sizes.length), i)),
  );
  const grandFinal = make('GRAND_FINAL', 0);
  wbFinal.next = { matchId: grandFinal.id, slot: 'TEAM1' };

  if (losers.length === 0) {
    wbFinal.loserNext = { matchId: grandFinal.id, slot: 'TEAM2' };
    return { losers, grandFinal };
  }

  losers.forEach((round, t) => {
    if (t === 0) {
      wbRounds[0]!.forEach((match, i) => {
        match.loserNext = {
          matchId: round[Math.floor(i / 2)]!.id,
          slot: i % 2 === 0 ? 'TEAM1' : 'TEAM2',
        };
      });
      return;
    }
    const previous = losers[t - 1]!;
    if (t % 2 === 1) {
      previous.forEach((match, j) => {
        match.next = { matchId: round[j]!.id, slot: 'TEAM1' };
      });
      const dropping = wbRounds[(t + 1) / 2]!;
      dropping.forEach((match, i) => {
        match.loserNext = { matchId: round[dropping.length - 1 - i]!.id, slot: 'TEAM2' };
      });
    } else {
      previous.forEach((match, j) => {
        match.next = {
          matchId: round[Math.floor(j / 2)]!.id,
          slot: j % 2 === 0 ? 'TEAM1' : 'TEAM2',
        };
      });
    }
  });
  losers[losers.length - 1]![0]!.next = { matchId: grandFinal.id, slot: 'TEAM2' };
  return { losers, grandFinal };
}
