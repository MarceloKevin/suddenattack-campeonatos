import { AppException } from '../../../common/errors/app.exception';
import { Errors } from '../../../common/errors/error-catalog';
import { LINEUP_MAX, RESERVA_MAX } from '../../teams/domain/roster';

/** Escalação de inscrição: exatamente 5 titulares e até 2 reservas (TournamentRegisterModal). */
export const ENTRY_LINEUP_SIZE = LINEUP_MAX;
export const ENTRY_RESERVES_MAX = RESERVA_MAX;

export type EntryRosterViolation = 'lineup_size' | 'reserves_limit' | 'duplicate_player';

/** Mesma ordem de checagem do registerTeamForTournament do frontend. */
export function entryRosterViolation(
  lineup: readonly string[],
  reserves: readonly string[],
): EntryRosterViolation | null {
  if (lineup.length !== ENTRY_LINEUP_SIZE) return 'lineup_size';
  if (reserves.length > ENTRY_RESERVES_MAX) return 'reserves_limit';
  const selected = [...lineup, ...reserves];
  if (new Set(selected).size !== selected.length) return 'duplicate_player';
  return null;
}

export function assertEntryRoster(lineup: readonly string[], reserves: readonly string[]): void {
  switch (entryRosterViolation(lineup, reserves)) {
    case 'lineup_size':
      throw new AppException(Errors.REGISTRATION_LINEUP_SIZE(ENTRY_LINEUP_SIZE));
    case 'reserves_limit':
      throw new AppException(Errors.REGISTRATION_RESERVES_LIMIT(ENTRY_RESERVES_MAX));
    case 'duplicate_player':
      throw new AppException(Errors.REGISTRATION_DUPLICATE_PLAYER);
    case null:
      return;
  }
}
