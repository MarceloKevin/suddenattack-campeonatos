import type { Prisma } from '../../generated/prisma/client';

export interface AuditEntry {
  /** null = ação do sistema (job). */
  actorId: string | null;
  /** "<entidade>.<ação>", ex.: "team.member_removed". */
  action: string;
  entity: string;
  entityId: string;
  metadata?: Prisma.InputJsonObject;
}

/** Grava no AuditLog dentro da transação da própria ação (se a ação falhar, o log some junto). */
export async function audit(tx: Prisma.TransactionClient, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({ data: entry });
}
