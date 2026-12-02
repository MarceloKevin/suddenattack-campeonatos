import type { RosterSlot, TeamRole } from '../../../generated/prisma/client';

/** Mesmos limites de src/utils/rosterHelpers.ts do frontend. */
export const TEAM_MAX_MEMBERS = 10;
export const LINEUP_MAX = 5;
export const RESERVA_MAX = 2;
export const OFFICIAL_ROSTER_MAX = 7;

export interface RosterMember {
  userId: string;
  role: TeamRole;
  rosterSlot: RosterSlot;
}

export const countBySlot = (members: readonly RosterMember[]) => {
  const lineup = members.filter((m) => m.rosterSlot === 'LINEUP').length;
  const reserva = members.filter((m) => m.rosterSlot === 'RESERVA').length;
  return { lineup, reserva, fora: members.length - lineup - reserva, official: lineup + reserva };
};

export type RosterViolation =
  | { reason: 'PLAYER_NOT_FOUND' }
  | { reason: 'LINEUP_FULL'; max: number }
  | { reason: 'RESERVES_FULL'; max: number }
  | { reason: 'OFFICIAL_FULL'; max: number };

/**
 * Porta de canAssignRosterSlot: Lineup ≤ 5, Reserva ≤ 2 e Lineup + Reserva ≤ 7.
 * Retorna null se a troca é permitida.
 */
export function rosterSlotViolation(
  members: readonly RosterMember[],
  userId: string,
  nextSlot: RosterSlot,
): RosterViolation | null {
  const current = members.find((m) => m.userId === userId);
  if (!current) return { reason: 'PLAYER_NOT_FOUND' };
  if (current.rosterSlot === nextSlot) return null;

  const counts = countBySlot(members);
  const lineup = counts.lineup - (current.rosterSlot === 'LINEUP' ? 1 : 0);
  const reserva = counts.reserva - (current.rosterSlot === 'RESERVA' ? 1 : 0);

  if (nextSlot === 'LINEUP' && lineup >= LINEUP_MAX) {
    return { reason: 'LINEUP_FULL', max: LINEUP_MAX };
  }
  if (nextSlot === 'RESERVA' && reserva >= RESERVA_MAX) {
    return { reason: 'RESERVES_FULL', max: RESERVA_MAX };
  }
  if (nextSlot !== 'FORA' && lineup + reserva >= OFFICIAL_ROSTER_MAX) {
    return { reason: 'OFFICIAL_FULL', max: OFFICIAL_ROSTER_MAX };
  }
  return null;
}

/** Papel após mudar de slot (regra de updateMemberRosterSlot no AuthContext). */
export function roleForSlot(role: TeamRole, slot: RosterSlot): TeamRole {
  if (role === 'CAPITAO') return 'CAPITAO';
  if (slot === 'RESERVA') return 'RESERVA';
  if (slot === 'LINEUP') return 'PLAYER';
  return role === 'COACH' ? 'COACH' : 'PLAYER';
}

/** Rótulo do histórico do time (TeamHistory.result no frontend) a partir da colocação. */
export function placementLabel(placement: number): string {
  if (placement <= 1) return 'CAMPEÃO';
  if (placement === 2) return 'VICE-CAMPEÃO';
  if (placement <= 4) return 'SEMIFINAL';
  if (placement <= 8) return 'QUARTAS DE FINAL';
  if (placement <= 16) return 'OITAVAS DE FINAL';
  return 'FASE DE GRUPOS';
}
