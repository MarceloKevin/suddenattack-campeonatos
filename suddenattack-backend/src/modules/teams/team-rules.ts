import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { Prisma } from '../../generated/prisma/client';

type Db = Prisma.TransactionClient;

export interface ActiveTeam {
  id: string;
  name: string;
  captainId: string;
  maxMembers: number;
}

export const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Time não excluído; senão TEAM_NOT_FOUND. */
export async function findActiveTeam(db: Db, teamId: string): Promise<ActiveTeam> {
  const team = await db.team.findFirst({
    where: { id: teamId, deletedAt: null },
    select: { id: true, name: true, captainId: true, maxMembers: true },
  });
  if (!team) throw new AppException(Errors.TEAM_NOT_FOUND);
  return team;
}

/** `action` completa a frase "Apenas o capitão pode ...". */
export function assertCaptain(team: ActiveTeam, actorId: string, action: string): void {
  if (team.captainId !== actorId) throw new AppException(Errors.TEAM_CAPTAIN_REQUIRED(action));
}

/** Membership ativa do usuário (no máximo uma, garantido por índice parcial). */
export function activeMembershipOf(db: Db, userId: string) {
  return db.teamMembership.findFirst({
    where: { userId, leftAt: null, team: { deletedAt: null } },
    select: { id: true, teamId: true, role: true, rosterSlot: true },
  });
}

/** Serializa alterações de elenco do mesmo time (contagem de vagas + inserção). */
export async function lockTeam(tx: Db, teamId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM teams WHERE id = ${teamId} FOR UPDATE`;
}

/**
 * Coloca o usuário no time (PLAYER, fora da escalação, como no requestJoinTeam do frontend),
 * respeitando maxMembers, e cancela os outros convites/pedidos pendentes dele.
 * Precisa rodar dentro de transação.
 */
export async function addMember(tx: Db, team: ActiveTeam, userId: string, now: Date) {
  await lockTeam(tx, team.id);
  const members = await tx.teamMembership.count({ where: { teamId: team.id, leftAt: null } });
  if (members >= team.maxMembers) throw new AppException(Errors.TEAM_FULL(team.maxMembers));

  try {
    await tx.teamMembership.create({
      data: { teamId: team.id, userId, role: 'PLAYER', rosterSlot: 'FORA', joinedAt: now },
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppException(Errors.TEAM_ALREADY_IN_TEAM);
    throw error;
  }

  const cancelled = { status: 'CANCELLED' as const, respondedAt: now };
  await tx.teamInvite.updateMany({ where: { userId, status: 'PENDING' }, data: cancelled });
  await tx.teamJoinRequest.updateMany({ where: { userId, status: 'PENDING' }, data: cancelled });
}
