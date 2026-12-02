import { AppException } from '../../common/errors/app.exception';
import { Errors, type ErrorDefinition } from '../../common/errors/error-catalog';
import { EngineError } from './domain/types';

function definitionFor(error: EngineError): ErrorDefinition {
  const { params } = error;
  switch (error.code) {
    case 'NOT_ENOUGH_TEAMS':
      return Errors.TOURNAMENT_NOT_ENOUGH_TEAMS;
    case 'BRACKET_TOO_LARGE':
      return Errors.ENGINE_BRACKET_TOO_LARGE(Number(params.max));
    case 'GROUPS_NOT_ENOUGH_TEAMS':
      return Errors.ENGINE_GROUPS_NOT_ENOUGH_TEAMS(Number(params.min), Number(params.groups));
    case 'MATCH_INVALID_SCORE':
      return Errors.MATCH_INVALID_SCORE(String(params.format));
    case 'MATCH_NOT_FOUND':
    case 'MATCH_IS_BYE':
    case 'MATCH_TEAMS_UNDEFINED':
    case 'MATCH_DRAW_NOT_ALLOWED':
    case 'MATCH_WINNER_MISMATCH':
    case 'MATCH_NOT_COMPLETED':
    case 'MATCH_REOPEN_BLOCKED':
      return Errors[error.code];
  }
}

/** Roda uma função pura do engine convertendo EngineError no erro do catálogo. */
export function runEngine<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof EngineError) throw new AppException(definitionFor(error));
    throw error;
  }
}
