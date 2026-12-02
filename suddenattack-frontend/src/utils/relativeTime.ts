const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "agora", "há 5 min", "há 3 h", "há 2 d" ou "12 out" / "12 out 2025" */
export const formatRelativeTime = (iso: string, now = Date.now()) => {
  const date = new Date(iso);
  const diff = Math.max(0, now - date.getTime());
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `há ${days} d`;
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${sameYear ? '' : ` ${date.getFullYear()}`}`;
};

/** "12/10/2026 às 21:14" */
export const formatFullDateTime = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "Termina em 2 d", "Termina em 5 h", "Encerrada" */
export const formatTimeLeft = (iso: string, now = Date.now()) => {
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return 'Encerrada';
  const minutes = Math.ceil(diff / 60_000);
  if (minutes < 60) return `Termina em ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Termina em ${hours} h`;
  return `Termina em ${Math.floor(hours / 24)} d`;
};
