/** Tipos e erro do domínio de partidas (sem Prisma). */

export type Slot = 'TEAM1' | 'TEAM2';
export type MatchFormat = 'MD1' | 'MD3' | 'MD5';
export type VetoAction = 'ban' | 'pick';
export type DecisionStatus = 'BANNED_TEAM1' | 'BANNED_TEAM2' | 'PICKED' | 'NOT_PLAYED';

export type MatchRuleCode =
  | 'VETO_POOL_TOO_SMALL'
  | 'VETO_COMPLETE'
  | 'VETO_NOT_YOUR_TURN'
  | 'VETO_WRONG_ACTION'
  | 'VETO_MAP_NOT_IN_POOL'
  | 'VETO_MAP_TAKEN'
  | 'MAP_NOT_FOUND'
  | 'MAP_DRAW'
  | 'MAP_INVALID_SCORE'
  | 'MAP_PREVIOUS_UNSCORED'
  | 'MAP_AFTER_DECIDED';

export class MatchRuleError extends Error {
  constructor(
    readonly code: MatchRuleCode,
    readonly params: Record<string, string | number> = {},
  ) {
    super(code);
    this.name = 'MatchRuleError';
  }
}

/** Mapas da série e mapas que o vencedor precisa ganhar. */
export const MAPS_TO_PLAY: Record<MatchFormat, number> = { MD1: 1, MD3: 3, MD5: 5 };
export const MAPS_TO_WIN: Record<MatchFormat, number> = { MD1: 1, MD3: 2, MD5: 3 };

export const sideForStep = (index: number): Slot => (index % 2 === 0 ? 'TEAM1' : 'TEAM2');
