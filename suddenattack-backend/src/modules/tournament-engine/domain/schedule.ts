import type { BracketRound } from './types';

/**
 * Agenda sugerida na geração, como o tournamentGenerator do frontend: grupos um por dia a
 * partir do início; mata-mata com deslocamento de dias por rodada; horários 18h, 19h e 20h
 * alternando :00 e :30. As horas são do fuso do torneio (`utcOffsetHours` atrás do UTC).
 */
export interface ScheduleOptions {
  /** Início do torneio; só o dia (no fuso do torneio) é usado. */
  startDate: Date;
  /** Horas atrás do UTC (America/Sao_Paulo = 3). */
  utcOffsetHours: number;
}

export const ROUND_DAY_OFFSET: Record<BracketRound, number> = {
  OITAVAS: 0,
  QUARTAS: 2,
  SEMIFINAL: 4,
  FINAL: 6,
  LB_R1: 1,
  LB_R2: 3,
  LB_R3: 5,
  LB_R4: 6,
  LB_R5: 7,
  LB_R6: 8,
  LB_FINAL: 9,
  GRAND_FINAL: 10,
};

const HOUR_MS = 3_600_000;

function slotTime(options: ScheduleOptions, dayOffset: number, index: number): Date {
  const local = new Date(options.startDate.getTime() - options.utcOffsetHours * HOUR_MS);
  return new Date(
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + dayOffset,
      18 + (index % 3) + options.utcOffsetHours,
      index % 2 === 0 ? 0 : 30,
    ),
  );
}

export const groupMatchTime = (options: ScheduleOptions, groupIndex: number, pairIndex: number) =>
  slotTime(options, groupIndex, pairIndex);

export const bracketMatchTime = (
  options: ScheduleOptions,
  round: BracketRound,
  indexInRound: number,
) => slotTime(options, ROUND_DAY_OFFSET[round], indexInRound);
