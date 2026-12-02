import { resolveByes } from './bracket';
import { attachLosersBracket } from './double-elim';
import { shuffle } from './groups';
import { formatForMatch, type ResolvedPhaseFormats } from './phase-formats';
import { bracketMatchTime, type ScheduleOptions } from './schedule';
import { blankMatch, buildWinnersBracket, MAX_BRACKET_TEAMS, nextPowerOfTwo } from './single-elim';
import {
  EngineError,
  isDoubleElimStructure,
  type BracketRound,
  type BracketSide,
  type EngineMatch,
  type TournamentStructure,
} from './types';

export interface KnockoutOptions {
  structure: TournamentStructure;
  formats: ResolvedPhaseFormats;
  /** matchNumber é único por torneio: o mata-mata começa depois das partidas de grupo. */
  firstMatchNumber?: number;
  schedule?: ScheduleOptions;
}

const sideOf = (round: BracketRound): BracketSide =>
  round === 'GRAND_FINAL' ? 'grand' : round.startsWith('LB_') ? 'losers' : 'winners';

/**
 * Porta de buildBracket/buildDoubleElimBracket. `participants` vem na ordem de seed (índice 0 =
 * seed 1). Chave = próxima potência de 2; as vagas que sobram são BYE e o time avança na hora.
 * IDs são provisórios (`wb-1`, `lb-9`, `gf-15`); o service troca pelos do banco.
 */
export function generateKnockoutBracket(
  participants: readonly string[],
  options: KnockoutOptions,
): EngineMatch[] {
  if (participants.length < 2) throw new EngineError('NOT_ENOUGH_TEAMS', { min: 2 });
  if (participants.length > MAX_BRACKET_TEAMS) {
    throw new EngineError('BRACKET_TOO_LARGE', { max: MAX_BRACKET_TEAMS });
  }

  const size = nextPowerOfTwo(participants.length);
  const double = isDoubleElimStructure(options.structure);
  const created: EngineMatch[] = [];
  const make = (round: BracketRound, indexInRound: number) => {
    const bracketSide = sideOf(round);
    const prefix =
      bracketSide === 'grand' ? 'gf' : bracketSide === 'losers' ? 'lb' : double ? 'wb' : 'b';
    const match = blankMatch({
      id: `${prefix}-${created.length + 1}`,
      round,
      bracketSide,
      matchNumber: (options.firstMatchNumber ?? 1) + created.length,
      format: formatForMatch(options.formats, options.structure, 'BRACKET', round),
      scheduledAt: options.schedule
        ? bracketMatchTime(options.schedule, round, indexInRound)
        : null,
    });
    created.push(match);
    return match;
  };

  const winners = buildWinnersBracket(participants, size, make);
  if (double) attachLosersBracket(winners, size, make);
  return resolveByes(created);
}

/**
 * Ordem de seed das inscrições: as que têm seed (definida pelo admin ou pelo sorteio do MIX)
 * primeiro, em ordem; as demais embaralhadas, como o sorteio aleatório do protótipo.
 */
export function seedOrder(
  entries: readonly { id: string; seed: number | null }[],
  rng: () => number,
): string[] {
  const seeded = entries
    .filter((e) => e.seed !== null)
    .sort((a, b) => a.seed! - b.seed! || a.id.localeCompare(b.id));
  const unseeded = entries.filter((e) => e.seed === null).map((e) => e.id);
  return [...seeded.map((e) => e.id), ...shuffle(unseeded, rng)];
}
