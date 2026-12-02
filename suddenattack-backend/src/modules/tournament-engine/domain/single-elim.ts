import type { BracketRound, BracketSide, EngineMatch, MatchFormat } from './types';

export const WINNERS_ROUNDS = ['OITAVAS', 'QUARTAS', 'SEMIFINAL', 'FINAL'] as const;
/** Maior chave que os nomes de rodada suportam (oitavas = 16 times). */
export const MAX_BRACKET_TEAMS = 16;

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Rodadas da chave superior para o tamanho (bracketRoundForSize + roundOrder do frontend). */
export function winnersRounds(size: number): BracketRound[] {
  const rounds = Math.log2(size);
  return WINNERS_ROUNDS.slice(WINNERS_ROUNDS.length - rounds);
}

/**
 * Posições da semeadura padrão: 1×N, depois os confrontos que só se cruzam no fim
 * (8 → 1×8, 4×5, 2×7, 3×6). Vagas além do número de times são BYE e caem nos melhores seeds,
 * então nunca há BYE contra BYE na primeira rodada.
 */
export function seedPositions(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((seed) => [seed, n + 1 - seed]);
  }
  return order;
}

export const blankMatch = (fields: {
  id: string;
  round: BracketRound;
  bracketSide: BracketSide;
  matchNumber: number;
  format: MatchFormat;
  scheduledAt: Date | null;
}): EngineMatch => ({
  ...fields,
  stage: 'BRACKET',
  groupId: null,
  team1: null,
  team2: null,
  team1Score: 0,
  team2Score: 0,
  winner: null,
  status: 'SCHEDULED',
  wo: false,
  isBye: false,
  completedAt: null,
  next: null,
  loserNext: null,
});

export interface WinnersBracket {
  /** rounds[r][i] = i-ésima partida da rodada r. */
  rounds: EngineMatch[][];
}

/**
 * Chave superior (eliminação simples): primeira rodada pela semeadura, vencedor da partida i
 * vai para a partida floor(i/2) da rodada seguinte (par → time 1, ímpar → time 2).
 */
export function buildWinnersBracket(
  participants: readonly string[],
  size: number,
  make: (round: BracketRound, indexInRound: number) => EngineMatch,
): WinnersBracket {
  const positions = seedPositions(size);
  const rounds = winnersRounds(size).map((round, r) =>
    Array.from({ length: size / 2 ** (r + 1) }, (_, i) => make(round, i)),
  );

  rounds[0]!.forEach((match, i) => {
    match.team1 = participants[positions[i * 2]! - 1] ?? null;
    match.team2 = participants[positions[i * 2 + 1]! - 1] ?? null;
  });

  rounds.forEach((round, r) => {
    const following = rounds[r + 1];
    if (!following) return;
    round.forEach((match, i) => {
      match.next = {
        matchId: following[Math.floor(i / 2)]!.id,
        slot: i % 2 === 0 ? 'TEAM1' : 'TEAM2',
      };
    });
  });
  return { rounds };
}
