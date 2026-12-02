import { bracketChampion, hasBothTeams } from './bracket';
import { DEFAULT_PHASE_FORMATS, type ResolvedPhaseFormats } from './phase-formats';
import { applyMatchResult } from './progression';
import { MAPS_TO_WIN } from './score';
import { EngineError, type EngineMatch, type MatchSlot } from './types';

export const NOW = new Date('2026-11-05T22:00:00.000Z');
export const FORMATS: ResolvedPhaseFormats = { ...DEFAULT_PHASE_FORMATS };

export const teams = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

export const byId = (matches: readonly EngineMatch[], id: string) =>
  matches.find((m) => m.id === id)!;

export const byRound = (matches: readonly EngineMatch[], round: EngineMatch['round']) =>
  matches.filter((m) => m.round === round).sort((a, b) => a.matchNumber - b.matchNumber);

/** Placar válido para o formato, com `winner` vencendo. */
export const winningScore = (match: EngineMatch, winner: MatchSlot) => {
  const maps = MAPS_TO_WIN[match.format];
  const [w, l] = maps === null ? [13, 7] : [maps, maps - 1];
  return winner === 'TEAM1' ? { score1: w, score2: l, winner } : { score1: l, score2: w, winner };
};

/** Próxima partida jogável (dois lados, ainda não encerrada), pela numeração. */
export const nextPlayable = (matches: readonly EngineMatch[]) =>
  [...matches]
    .filter((m) => m.status !== 'COMPLETED' && hasBothTeams(m))
    .sort((a, b) => a.matchNumber - b.matchNumber)[0];

/**
 * Joga tudo o que estiver disponível até acabar. Por padrão vence o "melhor seed"
 * (menor número em `tN`), o que torna os resultados previsíveis nos testes.
 */
export function playAll(
  start: readonly EngineMatch[],
  pick: (m: EngineMatch) => MatchSlot = bestSeed,
): { matches: EngineMatch[]; championHistory: (string | null)[] } {
  let matches = [...start];
  const championHistory: (string | null)[] = [];
  for (let guard = 0; guard < 500; guard += 1) {
    const match = nextPlayable(matches);
    if (!match) break;
    const result = applyMatchResult(matches, match.id, winningScore(match, pick(match)), NOW);
    matches = result.matches;
    championHistory.push(result.champion);
  }
  return { matches, championHistory };
}

const seedNumber = (id: string | null) => Number(id?.replace(/\D/g, '') ?? Infinity);

export const bestSeed = (m: EngineMatch): MatchSlot =>
  seedNumber(m.team1) < seedNumber(m.team2) ? 'TEAM1' : 'TEAM2';

export const championOf = (matches: readonly EngineMatch[]) => bracketChampion(matches);

export function expectEngineError(
  fn: () => unknown,
  code: EngineError['code'],
  params?: EngineError['params'],
): void {
  let error: unknown;
  try {
    fn();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(EngineError);
  expect(error).toMatchObject(params ? { code, params } : { code });
}
