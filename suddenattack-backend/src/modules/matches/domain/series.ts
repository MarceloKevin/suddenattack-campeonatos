import { MAPS_TO_WIN, MatchRuleError, type MatchFormat, type Slot } from './match-rules';
import type { VetoDecision } from './veto';

export const MAP_SCORE_MAX = 99;

export interface MapScore {
  team1Score: number | null;
  team2Score: number | null;
}

export interface PlayedMap extends MapScore {
  /** 1º mapa, 2º mapa… (ordem dos picks no veto). */
  number: number;
  mapId: string;
  pickedBy: Slot | null;
}

/** Mapas jogados = decisões PICKED (ou NOT_PLAYED, de dados antigos) na ordem do veto. */
export function playedMapsOf(decisions: readonly (VetoDecision & MapScore)[]): PlayedMap[] {
  return decisions
    .filter((d) => d.status === 'PICKED' || d.status === 'NOT_PLAYED')
    .sort((a, b) => a.order - b.order)
    .map((d, index) => ({
      number: index + 1,
      mapId: d.mapId,
      pickedBy: d.pickedBy,
      team1Score: d.team1Score,
      team2Score: d.team2Score,
    }));
}

/** Placar de um mapa: rounds inteiros de 0 a 99 e com vencedor. */
export function assertMapScore(team1Score: number, team2Score: number): void {
  for (const score of [team1Score, team2Score]) {
    if (!Number.isInteger(score) || score < 0 || score > MAP_SCORE_MAX) {
      throw new MatchRuleError('MAP_INVALID_SCORE');
    }
  }
  if (team1Score === team2Score) throw new MatchRuleError('MAP_DRAW');
}

export interface SeriesScore {
  team1Wins: number;
  team2Wins: number;
  /** Lado que fechou a série (2 mapas na MD3, 3 na MD5, o único na MD1). */
  winner: Slot | null;
  /** Placar a gravar na partida: rounds na MD1, mapas na MD3/MD5 (regra do engine). */
  score1: number;
  score2: number;
  /** Número dos mapas que não precisaram ser jogados (série decidida antes). */
  notPlayed: number[];
}

/**
 * Placar da série derivado dos mapas. Recusa buracos (mapa com placar depois de um sem) e
 * mapas com placar depois de a série já estar decidida.
 */
export function seriesScore(format: MatchFormat, maps: readonly PlayedMap[]): SeriesScore {
  const toWin = MAPS_TO_WIN[format];
  let team1Wins = 0;
  let team2Wins = 0;
  let winner: Slot | null = null;
  let gap = false;
  const notPlayed: number[] = [];

  for (const map of [...maps].sort((a, b) => a.number - b.number)) {
    const scored = map.team1Score !== null && map.team2Score !== null;
    if (!scored) {
      if (winner) notPlayed.push(map.number);
      gap = true;
      continue;
    }
    if (gap) throw new MatchRuleError('MAP_PREVIOUS_UNSCORED', { number: map.number });
    if (winner) throw new MatchRuleError('MAP_AFTER_DECIDED', { number: map.number });
    if (map.team1Score! > map.team2Score!) team1Wins += 1;
    else team2Wins += 1;
    if (team1Wins === toWin) winner = 'TEAM1';
    if (team2Wins === toWin) winner = 'TEAM2';
  }

  const single = format === 'MD1' ? maps.find((m) => m.team1Score !== null) : undefined;
  return {
    team1Wins,
    team2Wins,
    winner,
    score1: single ? single.team1Score! : team1Wins,
    score2: single ? single.team2Score! : team2Wins,
    notPlayed,
  };
}
