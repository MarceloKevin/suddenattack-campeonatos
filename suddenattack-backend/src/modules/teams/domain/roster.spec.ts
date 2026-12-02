import type { RosterSlot, TeamRole } from '../../../generated/prisma/client';
import {
  countBySlot,
  placementLabel,
  roleForSlot,
  rosterSlotViolation,
  type RosterMember,
} from './roster';

const member = (
  userId: string,
  rosterSlot: RosterSlot,
  role: TeamRole = 'PLAYER',
): RosterMember => ({
  userId,
  role,
  rosterSlot,
});

const team = (lineup: number, reserva: number, fora: number): RosterMember[] => [
  ...Array.from({ length: lineup }, (_, i) => member(`l${i}`, 'LINEUP')),
  ...Array.from({ length: reserva }, (_, i) => member(`r${i}`, 'RESERVA', 'RESERVA')),
  ...Array.from({ length: fora }, (_, i) => member(`f${i}`, 'FORA')),
];

describe('countBySlot', () => {
  it('conta lineup, reservas, fora e escalação oficial', () => {
    expect(countBySlot(team(5, 2, 3))).toEqual({ lineup: 5, reserva: 2, fora: 3, official: 7 });
  });
});

describe('rosterSlotViolation (canAssignRosterSlot)', () => {
  it('jogador fora do time', () => {
    expect(rosterSlotViolation(team(1, 0, 0), 'x', 'LINEUP')).toEqual({
      reason: 'PLAYER_NOT_FOUND',
    });
  });

  it('mesmo slot é permitido', () => {
    expect(rosterSlotViolation(team(5, 2, 1), 'l0', 'LINEUP')).toBeNull();
  });

  it('lineup cheia (5/5)', () => {
    expect(rosterSlotViolation(team(5, 0, 1), 'f0', 'LINEUP')).toEqual({
      reason: 'LINEUP_FULL',
      max: 5,
    });
  });

  it('reservas cheias (2/2)', () => {
    expect(rosterSlotViolation(team(3, 2, 1), 'f0', 'RESERVA')).toEqual({
      reason: 'RESERVES_FULL',
      max: 2,
    });
  });

  it('trocar de lineup para reserva não conta o próprio jogador duas vezes', () => {
    expect(rosterSlotViolation(team(5, 1, 0), 'l0', 'RESERVA')).toBeNull();
    expect(rosterSlotViolation(team(4, 2, 0), 'r0', 'LINEUP')).toBeNull();
  });

  it('com 5 + 2 escalados, quem está fora não entra em nenhum slot', () => {
    expect(rosterSlotViolation(team(5, 2, 1), 'f0', 'RESERVA')).toEqual({
      reason: 'RESERVES_FULL',
      max: 2,
    });
    expect(rosterSlotViolation(team(5, 2, 1), 'f0', 'LINEUP')).toEqual({
      reason: 'LINEUP_FULL',
      max: 5,
    });
  });

  it('escalação oficial acima de 7 (dados legados) bloqueia novas entradas', () => {
    expect(rosterSlotViolation(team(7, 0, 1), 'f0', 'RESERVA')).toEqual({
      reason: 'OFFICIAL_FULL',
      max: 7,
    });
  });

  it('mover para fora é sempre permitido', () => {
    expect(rosterSlotViolation(team(5, 2, 0), 'l0', 'FORA')).toBeNull();
  });
});

describe('roleForSlot (updateMemberRosterSlot)', () => {
  it.each([
    ['CAPITAO', 'RESERVA', 'CAPITAO'],
    ['CAPITAO', 'FORA', 'CAPITAO'],
    ['PLAYER', 'RESERVA', 'RESERVA'],
    ['RESERVA', 'LINEUP', 'PLAYER'],
    ['COACH', 'LINEUP', 'PLAYER'],
    ['COACH', 'FORA', 'COACH'],
    ['RESERVA', 'FORA', 'PLAYER'],
  ] as [TeamRole, RosterSlot, TeamRole][])('%s → %s vira %s', (role, slot, expected) => {
    expect(roleForSlot(role, slot)).toBe(expected);
  });
});

describe('placementLabel', () => {
  it.each([
    [1, 'CAMPEÃO'],
    [2, 'VICE-CAMPEÃO'],
    [3, 'SEMIFINAL'],
    [4, 'SEMIFINAL'],
    [5, 'QUARTAS DE FINAL'],
    [9, 'OITAVAS DE FINAL'],
    [17, 'FASE DE GRUPOS'],
  ])('%i → %s', (placement, label) => {
    expect(placementLabel(placement)).toBe(label);
  });
});
