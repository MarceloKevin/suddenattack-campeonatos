import { AppException } from '../../common/errors/app.exception';
import { Errors, type ErrorDefinition } from '../../common/errors/error-catalog';
import { MatchRuleError } from './domain/match-rules';

function definitionFor(error: MatchRuleError): ErrorDefinition {
  const { params } = error;
  switch (error.code) {
    case 'VETO_POOL_TOO_SMALL':
      return Errors.MATCH_VETO_POOL_TOO_SMALL(Number(params.needed), String(params.format));
    case 'VETO_WRONG_ACTION':
      return Errors.MATCH_VETO_WRONG_ACTION(String(params.action));
    case 'VETO_COMPLETE':
      return Errors.MATCH_VETO_COMPLETE;
    case 'VETO_NOT_YOUR_TURN':
      return Errors.MATCH_VETO_NOT_YOUR_TURN;
    case 'VETO_MAP_NOT_IN_POOL':
      return Errors.MATCH_VETO_MAP_NOT_IN_POOL;
    case 'VETO_MAP_TAKEN':
      return Errors.MATCH_VETO_MAP_TAKEN;
    case 'MAP_NOT_FOUND':
      return Errors.MATCH_MAP_NOT_FOUND;
    case 'MAP_DRAW':
      return Errors.MATCH_MAP_DRAW;
    case 'MAP_INVALID_SCORE':
      return Errors.MATCH_MAP_INVALID_SCORE;
    case 'MAP_PREVIOUS_UNSCORED':
      return Errors.MATCH_MAP_PREVIOUS_UNSCORED;
    case 'MAP_AFTER_DECIDED':
      return Errors.MATCH_MAP_AFTER_DECIDED;
  }
}

/** Roda uma regra pura de partida convertendo MatchRuleError no erro do catálogo. */
export function runRule<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof MatchRuleError) throw new AppException(definitionFor(error));
    throw error;
  }
}
