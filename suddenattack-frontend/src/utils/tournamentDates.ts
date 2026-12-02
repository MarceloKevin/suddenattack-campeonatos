/** Datas de torneio são salvas como "05 NOV 2026"; os campos de data usam "2026-11-05". */

const MONTHS_PT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-11-05" → "05 NOV 2026" */
export const isoToTournamentDate = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-');
  return `${day} ${MONTHS_PT[Number(month) - 1]} ${year}`;
};

/** "05 NOV 2026" → "2026-11-05"; retorna '' se o texto não estiver nesse formato */
export const tournamentDateToIso = (value?: string) => {
  const parts = (value ?? '').trim().toUpperCase().split(/\s+/);
  if (parts.length < 3) return '';
  const day = Number(parts[0]);
  const month = MONTHS_PT.indexOf(parts[1]);
  const year = Number(parts[2]);
  if (!day || month < 0 || !year) return '';
  return `${year}-${pad(month + 1)}-${pad(day)}`;
};
