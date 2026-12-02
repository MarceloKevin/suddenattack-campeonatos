import type { TournamentStructure } from '../../../generated/prisma/client';

/** Mesmos rótulos do frontend (TOURNAMENT_STRUCTURE_LABELS em src/types/index.ts). */
export const TOURNAMENT_STRUCTURE_LABELS: Record<TournamentStructure, string> = {
  single_elim: 'Mata-mata — eliminação única',
  double_elim: 'Mata-mata — dupla eliminação',
  groups_single_elim: 'Fase de grupos + mata-mata (eliminação única)',
  groups_double_elim: 'Fase de grupos + mata-mata (dupla eliminação)',
  mix_single_elim: 'MIX Mata-mata',
};

export const TOURNAMENT_STRUCTURES = Object.keys(
  TOURNAMENT_STRUCTURE_LABELS,
) as TournamentStructure[];

/** Percentual com uma casa decimal (ex.: 66.7); 0 sem partidas. */
export const winRate = (wins: number, matches: number): number =>
  matches === 0 ? 0 : Math.round((wins / matches) * 1000) / 10;

export interface TitleByFormat {
  structure: TournamentStructure;
  label: string;
  count: number;
}

/** Títulos (1º lugar) agrupados por estrutura de torneio; sempre devolve todas as estruturas. */
export function titlesByStructure(championships: TournamentStructure[]): TitleByFormat[] {
  return TOURNAMENT_STRUCTURES.map((structure) => ({
    structure,
    label: TOURNAMENT_STRUCTURE_LABELS[structure],
    count: championships.filter((s) => s === structure).length,
  }));
}
