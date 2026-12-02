import { groupMatchTime, type ScheduleOptions } from './schedule';
import { EngineError, type EngineMatch, type MatchFormat } from './types';

export const GROUP_NAMES = [
  'GRUPO A',
  'GRUPO B',
  'GRUPO C',
  'GRUPO D',
  'GRUPO E',
  'GRUPO F',
  'GRUPO G',
  'GRUPO H',
] as const;

export const MIN_GROUP_SIZE = 2;

export interface GeneratedGroup {
  /** Chave provisória (`group-a`…); o service troca pelo ID do banco. */
  id: string;
  name: string;
  order: number;
  entryIds: string[];
}

/** Distribui times nos grupos: o resto vai para os primeiros (ex.: 16 em 3 → 6, 5, 5). */
export function distributeTeamsPerGroup(teamCount: number, groupCount: number): number[] {
  const groups = Math.max(1, Math.floor(groupCount));
  const total = Math.max(0, Math.floor(teamCount));
  const base = Math.floor(total / groups);
  const remainder = total % groups;
  return Array.from({ length: groups }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** Como buildGroups: configurado ou ceil(times / 4), entre 2 e 8. */
export function resolveGroupCount(teamCount: number, configured?: number | null): number {
  const auto = Math.max(2, Math.ceil(teamCount / 4));
  return Math.min(GROUP_NAMES.length, Math.max(2, configured ?? auto));
}

export function shuffle<T>(list: readonly T[], rng: () => number): T[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

/**
 * Porta de buildGroups: embaralha e distribui em rodízio (índice % grupos). Diferente do
 * protótipo, recusa grupos com menos de 2 times (não teriam partidas).
 */
export function generateGroups(
  entryIds: readonly string[],
  groupCount: number,
  rng: () => number,
): GeneratedGroup[] {
  const count = Math.min(GROUP_NAMES.length, Math.max(2, Math.floor(groupCount)));
  if (entryIds.length < count * MIN_GROUP_SIZE) {
    throw new EngineError('GROUPS_NOT_ENOUGH_TEAMS', {
      min: count * MIN_GROUP_SIZE,
      groups: count,
    });
  }
  const groups: GeneratedGroup[] = Array.from({ length: count }, (_, i) => ({
    id: `group-${String.fromCharCode(97 + i)}`,
    name: GROUP_NAMES[i]!,
    order: i,
    entryIds: [],
  }));
  shuffle(entryIds, rng).forEach((entryId, index) => {
    groups[index % count]!.entryIds.push(entryId);
  });
  return groups;
}

/** Todos contra todos dentro do grupo (pares i < j), numerados em sequência entre os grupos. */
export function generateGroupMatches(
  groups: readonly GeneratedGroup[],
  format: MatchFormat,
  options: { firstMatchNumber?: number; schedule?: ScheduleOptions } = {},
): EngineMatch[] {
  const matches: EngineMatch[] = [];
  let matchNumber = options.firstMatchNumber ?? 1;
  groups.forEach((group, groupIndex) => {
    let pairIndex = 0;
    for (let i = 0; i < group.entryIds.length; i += 1) {
      for (let j = i + 1; j < group.entryIds.length; j += 1) {
        matches.push({
          id: `g-${matchNumber}`,
          stage: 'GROUP',
          groupId: group.id,
          round: null,
          bracketSide: null,
          matchNumber,
          format,
          team1: group.entryIds[i]!,
          team2: group.entryIds[j]!,
          team1Score: 0,
          team2Score: 0,
          winner: null,
          status: 'SCHEDULED',
          wo: false,
          isBye: false,
          scheduledAt: options.schedule
            ? groupMatchTime(options.schedule, groupIndex, pairIndex)
            : null,
          completedAt: null,
          next: null,
          loserNext: null,
        });
        matchNumber += 1;
        pairIndex += 1;
      }
    }
  });
  return matches;
}

export const groupMatches = (matches: readonly EngineMatch[]) =>
  matches.filter((m) => m.stage === 'GROUP');

/** Fase de grupos encerrada: existe e todas as partidas têm resultado. */
export function isGroupStageComplete(matches: readonly EngineMatch[]): boolean {
  const games = groupMatches(matches);
  return games.length > 0 && games.every((m) => m.status === 'COMPLETED');
}

export interface GroupPositions {
  order: number;
  /** IDs das inscrições na ordem da classificação. */
  ranking: string[];
}

/**
 * Classificados em ordem de seed para o mata-mata: todos os 1º colocados (na ordem dos
 * grupos), depois os 2º… Com a semeadura padrão da chave, 1º de um grupo enfrenta 2º de outro.
 */
export function groupQualifiers(
  groups: readonly GroupPositions[],
  qualifyPerGroup: number,
  max: number,
): string[] {
  const ordered = [...groups].sort((a, b) => a.order - b.order);
  const qualifiers: string[] = [];
  for (let position = 0; position < qualifyPerGroup; position += 1) {
    for (const group of ordered) {
      const entryId = group.ranking[position];
      if (entryId) qualifiers.push(entryId);
    }
  }
  return qualifiers.slice(0, max);
}
