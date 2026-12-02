import type { Prisma } from '../../generated/prisma/client';

/** Serializa as escritas que contam vagas do torneio (inscrições, confirmações, sorteio). */
export async function lockTournament(tx: Prisma.TransactionClient, tournamentId: string) {
  await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
  return tx.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, status: true, structure: true, maxTeams: true, maxPlayers: true },
  });
}

export type LockedTournament = NonNullable<Awaited<ReturnType<typeof lockTournament>>>;
