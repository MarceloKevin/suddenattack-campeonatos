/** Brasil sem horário de verão desde 2019: America/Sao_Paulo = UTC-3. */
export const SAO_PAULO_OFFSET_HOURS = 3;

/** Data/hora no fuso de São Paulo. `month` é 1–12. */
export function saoPauloDate(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
): Date {
  return new Date(
    Date.UTC(year, month - 1, day, hour + SAO_PAULO_OFFSET_HOURS, minute, second, ms),
  );
}
