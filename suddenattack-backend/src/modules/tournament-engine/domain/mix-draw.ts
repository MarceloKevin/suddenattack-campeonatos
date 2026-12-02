import { MIX_TEAM_SIZE } from '../../tournaments/domain/tournament-settings';

export interface MixDrawResult {
  /** Times completos, na ordem do sorteio (o índice + 1 vira a seed "MIX #n"). */
  teams: string[][];
  /** Aprovados que sobraram por não completar um time. */
  leftOut: string[];
}

/**
 * Porta `drawMixTeamsFrom` (mixHelpers.ts): Fisher–Yates sobre os aprovados e times completos
 * de `teamSize`; o resto fica sem time. A ordem de entrada precisa ser estável para que a mesma
 * semente reproduza o mesmo sorteio.
 */
export function drawMixTeams(
  playerIds: readonly string[],
  rng: () => number,
  teamSize: number = MIX_TEAM_SIZE,
): MixDrawResult {
  const shuffled = [...playerIds];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }

  const teamCount = Math.floor(shuffled.length / teamSize);
  return {
    teams: Array.from({ length: teamCount }, (_, idx) =>
      shuffled.slice(idx * teamSize, (idx + 1) * teamSize),
    ),
    leftOut: shuffled.slice(teamCount * teamSize),
  };
}
