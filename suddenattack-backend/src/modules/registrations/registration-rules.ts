import type { AuthUser } from '../../common/auth/auth-user';
import { isAdminUserType } from '../../common/auth/user-type';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import type { Prisma } from '../../generated/prisma/client';
import { lockTournament, type LockedTournament } from '../tournaments/tournament-lock';

/** Trava o torneio na transação; rascunhos só existem para admins. */
export async function loadTournamentForUpdate(
  tx: Prisma.TransactionClient,
  tournamentId: string,
  actor: AuthUser,
): Promise<LockedTournament> {
  const tournament = await lockTournament(tx, tournamentId);
  if (!tournament || (tournament.status === 'draft' && !isAdminUserType(actor.userType))) {
    throw new AppException(Errors.TOURNAMENT_NOT_FOUND);
  }
  return tournament;
}

/** Confirmações e seeds só mudam antes do início; depois disso a tabela é a fonte da verdade. */
export function assertRegistrationsEditable(tournament: LockedTournament): void {
  if (tournament.status === 'active' || tournament.status === 'finished') {
    throw new AppException(Errors.REGISTRATION_LOCKED);
  }
}
