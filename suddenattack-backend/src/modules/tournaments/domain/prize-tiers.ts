export interface PrizeTierInput {
  type: 'single' | 'range';
  fromPlace: number;
  toPlace: number;
  reward: string;
  points: number;
}

/** Faixa de uma colocação só é sempre "single" com toPlace = fromPlace (CHECK no banco). */
export function normalizePrizeTier(tier: PrizeTierInput): PrizeTierInput {
  if (tier.type === 'single' || tier.toPlace === tier.fromPlace) {
    return { ...tier, type: 'single', toPlace: tier.fromPlace };
  }
  return tier;
}

/** Primeira colocação coberta por duas faixas, ou null se não há sobreposição. */
export function findOverlappingPlace(tiers: readonly PrizeTierInput[]): number | null {
  const sorted = [...tiers].sort((a, b) => a.fromPlace - b.fromPlace || a.toPlace - b.toPlace);
  for (let i = 1; i < sorted.length; i += 1) {
    const previous = sorted[i - 1]!;
    const current = sorted[i]!;
    if (current.fromPlace <= previous.toPlace) return current.fromPlace;
  }
  return null;
}

/** Porta de formatPrizePoints / formatTierPrize (src/types/index.ts do frontend). */
export const formatPrizePoints = (points: number): string =>
  `${points} ${points === 1 ? 'ponto' : 'pontos'}`;

export const formatTierPrize = (tier: Pick<PrizeTierInput, 'reward' | 'points'>): string =>
  [tier.reward.trim(), tier.points ? formatPrizePoints(tier.points) : '']
    .filter(Boolean)
    .join(' + ');

/** Porta de formatPrizePlaceLabel (PrizeTiersEditor.tsx). */
export const prizePlaceLabel = (tier: Pick<PrizeTierInput, 'fromPlace' | 'toPlace'>): string =>
  tier.fromPlace === tier.toPlace
    ? `${tier.fromPlace}º COLOCADO`
    : `${tier.fromPlace}º AO ${tier.toPlace}º COLOCADO`;

/** Prêmios de 1º, 2º e 3º derivados das faixas (substituem firstPlacePrize & cia. do protótipo). */
export function podiumPrizes(tiers: readonly PrizeTierInput[]) {
  const prizeFor = (place: number) => {
    const tier = tiers.find((t) => t.fromPlace <= place && place <= t.toPlace);
    return tier ? formatTierPrize(tier) || null : null;
  };
  return { first: prizeFor(1), second: prizeFor(2), third: prizeFor(3) };
}
