import {
  isDoubleElimStructure,
  type BracketRound,
  type MatchFormat,
  type MatchStage,
  type TournamentStructure,
} from './types';

/** Mesmos padrões de DEFAULT_PHASE_FORMATS (src/types/index.ts do frontend). */
export const DEFAULT_PHASE_FORMATS = {
  groups: 'MD1',
  knockout: 'MD3',
  final: 'MD5',
  winnersFinal: 'MD3',
  losersFinal: 'MD3',
} as const satisfies Record<string, MatchFormat>;

export interface StoredPhaseFormats {
  groupFormat: MatchFormat;
  knockoutFormat: MatchFormat;
  finalFormat: MatchFormat;
  winnersFinalFormat: MatchFormat | null;
  losersFinalFormat: MatchFormat | null;
}

export interface ResolvedPhaseFormats {
  groups: MatchFormat;
  knockout: MatchFormat;
  final: MatchFormat;
  winnersFinal: MatchFormat;
  losersFinal: MatchFormat;
}

/** Porta de resolvePhaseFormats: finais das chaves superior/inferior herdam o formato da final. */
export const resolvePhaseFormats = (t: StoredPhaseFormats): ResolvedPhaseFormats => ({
  groups: t.groupFormat,
  knockout: t.knockoutFormat,
  final: t.finalFormat,
  winnersFinal: t.winnersFinalFormat ?? t.finalFormat,
  losersFinal: t.losersFinalFormat ?? t.finalFormat,
});

/** Porta de resolveMatchFormatFromTournament (matchHelpers.ts). */
export function formatForMatch(
  formats: ResolvedPhaseFormats,
  structure: TournamentStructure,
  stage: MatchStage,
  round: BracketRound | null,
): MatchFormat {
  if (stage === 'GROUP') return formats.groups;
  if (isDoubleElimStructure(structure)) {
    if (round === 'FINAL') return formats.winnersFinal;
    if (round === 'LB_FINAL') return formats.losersFinal;
  }
  if (round === 'FINAL' || round === 'GRAND_FINAL' || round === 'LB_FINAL') return formats.final;
  return formats.knockout;
}
