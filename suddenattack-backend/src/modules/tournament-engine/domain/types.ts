/** Tipos próprios do engine: espelham as colunas de `Match`, sem depender do client do Prisma. */

export type MatchSlot = 'TEAM1' | 'TEAM2';
export type MatchFormat = 'MD1' | 'MD3' | 'MD5';
export type MatchStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED';
export type MatchStage = 'GROUP' | 'BRACKET';
export type BracketSide = 'winners' | 'losers' | 'grand';
export type BracketRound =
  | 'OITAVAS'
  | 'QUARTAS'
  | 'SEMIFINAL'
  | 'FINAL'
  | 'LB_R1'
  | 'LB_R2'
  | 'LB_R3'
  | 'LB_R4'
  | 'LB_R5'
  | 'LB_R6'
  | 'LB_FINAL'
  | 'GRAND_FINAL';
export type TournamentStructure =
  'single_elim' | 'double_elim' | 'groups_single_elim' | 'groups_double_elim' | 'mix_single_elim';

export interface MatchLink {
  matchId: string;
  slot: MatchSlot;
}

/** Partida como o engine enxerga: lados são IDs de inscrição (null = "A DEFINIR"). */
export interface EngineMatch {
  id: string;
  stage: MatchStage;
  groupId: string | null;
  round: BracketRound | null;
  bracketSide: BracketSide | null;
  matchNumber: number;
  format: MatchFormat;
  team1: string | null;
  team2: string | null;
  team1Score: number;
  team2Score: number;
  winner: string | null;
  status: MatchStatus;
  wo: boolean;
  isBye: boolean;
  scheduledAt: Date | null;
  completedAt: Date | null;
  /** Para onde vai o vencedor. */
  next: MatchLink | null;
  /** Para onde vai o perdedor (dupla eliminação). */
  loserNext: MatchLink | null;
}

export type EngineErrorCode =
  | 'NOT_ENOUGH_TEAMS'
  | 'BRACKET_TOO_LARGE'
  | 'GROUPS_NOT_ENOUGH_TEAMS'
  | 'MATCH_NOT_FOUND'
  | 'MATCH_IS_BYE'
  | 'MATCH_TEAMS_UNDEFINED'
  | 'MATCH_DRAW_NOT_ALLOWED'
  | 'MATCH_WINNER_MISMATCH'
  | 'MATCH_INVALID_SCORE'
  | 'MATCH_NOT_COMPLETED'
  | 'MATCH_REOPEN_BLOCKED';

/** Regra do engine violada; o service converte para o erro do catálogo. */
export class EngineError extends Error {
  constructor(
    readonly code: EngineErrorCode,
    readonly params: Record<string, number | string> = {},
  ) {
    super(code);
    this.name = 'EngineError';
  }
}

export const isDoubleElimStructure = (structure: TournamentStructure) =>
  structure === 'double_elim' || structure === 'groups_double_elim';

export const isGroupsStructure = (structure: TournamentStructure) =>
  structure === 'groups_single_elim' || structure === 'groups_double_elim';

export const slotTeam = (match: EngineMatch, slot: MatchSlot) =>
  slot === 'TEAM1' ? match.team1 : match.team2;

export const otherSlot = (slot: MatchSlot): MatchSlot => (slot === 'TEAM1' ? 'TEAM2' : 'TEAM1');
