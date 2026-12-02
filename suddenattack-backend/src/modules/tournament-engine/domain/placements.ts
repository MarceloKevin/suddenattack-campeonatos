import { bracketChampion, bracketMatches, decisiveMatch, loserOf } from './bracket';
import type { GroupPositions } from './groups';
import type { EngineMatch } from './types';

export interface Placement {
  entryId: string;
  /** Colocação com empates ("1, 2, 3, 3, 5…"): quem cai na mesma rodada divide a posição. */
  placement: number;
}

export interface PrizeTierRef {
  id: string;
  fromPlace: number;
  toPlace: number;
  points: number;
}

export interface PlacementResult extends Placement {
  prizeTierId: string | null;
  points: number;
}

/** Quantos `next` até a partida decisiva (0 = a própria decisiva). */
function distanceToDecisive(matches: readonly EngineMatch[]): Map<string, number> {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const memo = new Map<string, number>();
  const distance = (match: EngineMatch): number => {
    const cached = memo.get(match.id);
    if (cached !== undefined) return cached;
    const next = match.next ? byId.get(match.next.matchId) : undefined;
    const value = next ? distance(next) + 1 : 0;
    memo.set(match.id, value);
    return value;
  };
  return new Map(matches.map((m) => [m.id, distance(m)]));
}

/** Competição com empates: posição = 1 + quantos ficaram estritamente à frente. */
function rankByKey(keys: readonly { entryId: string; key: number }[], offset: number): Placement[] {
  return [...keys]
    .sort((a, b) => a.key - b.key || a.entryId.localeCompare(b.entryId))
    .map(({ entryId, key }) => ({
      entryId,
      placement: offset + 1 + keys.filter((other) => other.key < key).length,
    }));
}

/**
 * Colocações finais (para aplicar os prizeTiers), só com a chave completa:
 * - mata-mata: campeão 1º; os demais pela rodada em que foram eliminados — perdedor da final
 *   2º, semifinais dividem o 3º, quartas o 5º… Na dupla eliminação conta a partida da segunda
 *   derrota (grande final, final inferior, rodadas inferiores);
 * - quem caiu na fase de grupos fica depois de todos do mata-mata, pela posição no grupo
 *   (todos os 3º colocados dividem a mesma posição, depois os 4º…).
 */
export function computeFinalPlacements(input: {
  matches: readonly EngineMatch[];
  groups?: readonly GroupPositions[];
}): Placement[] | null {
  const champion = bracketChampion(input.matches);
  const bracket = bracketMatches(input.matches);
  if (!champion || !decisiveMatch(bracket)) return null;

  const distance = distanceToDecisive(bracket);
  const eliminated = new Map<string, number>();
  const inBracket = new Set<string>();
  for (const match of bracket) {
    if (match.team1) inBracket.add(match.team1);
    if (match.team2) inBracket.add(match.team2);
    const loser = loserOf(match);
    if (!match.isBye && match.status === 'COMPLETED' && loser && !match.loserNext) {
      eliminated.set(loser, distance.get(match.id)!);
    }
  }

  const knockout = rankByKey(
    [...inBracket].map((entryId) => ({
      entryId,
      key: entryId === champion ? -1 : (eliminated.get(entryId) ?? Number.MAX_SAFE_INTEGER),
    })),
    0,
  );

  const groupOnly = (input.groups ?? []).flatMap((group) =>
    group.ranking
      .map((entryId, position) => ({ entryId, key: position }))
      .filter(({ entryId }) => !inBracket.has(entryId)),
  );
  return [...knockout, ...rankByKey(groupOnly, knockout.length)];
}

/** Faixa de premiação que cobre a colocação (single ou range) e seus pontos de ranking. */
export function applyPrizeTiers(
  placements: readonly Placement[],
  tiers: readonly PrizeTierRef[],
): PlacementResult[] {
  return placements.map((p) => {
    const tier = tiers.find((t) => t.fromPlace <= p.placement && p.placement <= t.toPlace);
    return { ...p, prizeTierId: tier?.id ?? null, points: tier?.points ?? 0 };
  });
}
