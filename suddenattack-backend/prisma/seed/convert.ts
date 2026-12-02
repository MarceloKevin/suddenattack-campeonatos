/**
 * Conversões puras dos mocks do frontend para o schema normalizado (sem acesso ao banco).
 */
import { SAO_PAULO_OFFSET_HOURS, saoPauloDate } from '../../src/common/domain/sao-paulo-time';
import type { MockBracketRound, MockBracketSide, MockMatchFormat } from './frontend-mocks.types';

export { saoPauloDate };

const MONTHS_SHORT = [
  'JAN',
  'FEV',
  'MAR',
  'ABR',
  'MAI',
  'JUN',
  'JUL',
  'AGO',
  'SET',
  'OUT',
  'NOV',
  'DEZ',
];
const MONTHS_LONG = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const monthFromShort = (value: string): number => {
  const index = MONTHS_SHORT.indexOf(value.toUpperCase());
  if (index < 0) throw new Error(`Mês desconhecido: "${value}"`);
  return index + 1;
};

export interface ParseDateOptions {
  /** Instante usado para "Hoje"/"Agora". */
  now: Date;
  /** Ano para formatos sem ano, como "20 SET - 19:00". */
  year?: number;
}

/**
 * Converte as datas em texto dos mocks. Formatos aceitos:
 * "23/09/2026 14:32", "12/01/2026", "01 NOV 2026", "20 SET - 19:00" (exige `year`),
 * "20 SET 2026 - 19:00", "Janeiro de 2026", "Hoje"/"Agora" e ISO 8601.
 * "A definir", "Encerrado" e vazio viram `null`; qualquer outro formato lança erro.
 */
export function parseMockDate(value: string | undefined, options: ParseDateOptions): Date | null {
  const text = value?.trim() ?? '';
  if (!text || /^(a definir|encerrado)$/i.test(text)) return null;
  if (/^(hoje|agora)$/i.test(text)) return new Date(options.now);

  let match = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(text);
  if (match) {
    const [, d, m, y, h = '0', min = '0'] = match;
    return saoPauloDate(Number(y), Number(m), Number(d), Number(h), Number(min));
  }

  match = /^(\d{1,2}) ([A-Za-z]{3})(?: (\d{4}))?(?: - (\d{2}):(\d{2}))?$/.exec(text);
  if (match) {
    const [, d, mon, y, h = '0', min = '0'] = match;
    const year = y ? Number(y) : options.year;
    if (!year) throw new Error(`Data sem ano e sem ano de referência: "${text}"`);
    return saoPauloDate(year, monthFromShort(mon!), Number(d), Number(h), Number(min));
  }

  match = /^([\p{L}]+) de (\d{4})$/u.exec(text);
  if (match) {
    const month = MONTHS_LONG.indexOf(match[1]!.toLowerCase());
    if (month < 0) throw new Error(`Mês desconhecido: "${match[1]}"`);
    return saoPauloDate(Number(match[2]), month + 1, 1);
  }

  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) return date;
  }

  throw new Error(`Data em formato desconhecido: "${text}"`);
}

/** Como parseMockDate, mas exige uma data. */
export function requireMockDate(value: string | undefined, options: ParseDateOptions): Date {
  const date = parseMockDate(value, options);
  if (!date) throw new Error(`Data obrigatória ausente: "${value ?? ''}"`);
  return date;
}

/** "21:14" → hoje nesse horário (São Paulo); se ainda não chegou, ontem. */
export function timeOfDayBefore(time: string, now: Date): Date {
  const match = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!match) throw new Error(`Horário inválido: "${time}"`);
  const local = new Date(now.getTime() - SAO_PAULO_OFFSET_HOURS * 3_600_000);
  const date = saoPauloDate(
    local.getUTCFullYear(),
    local.getUTCMonth() + 1,
    local.getUTCDate(),
    Number(match[1]),
    Number(match[2]),
  );
  return date > now ? new Date(date.getTime() - 86_400_000) : date;
}

/** Mesma chave de unicidade usada pelo módulo maps. */
export { normalizeMapName } from '../../src/modules/maps/domain/map-name';

export const isExternalUrl = (value: string | undefined): value is string =>
  typeof value === 'string' && /^https?:\/\//i.test(value);

/** Logo de time sem imagem (emoji ou asset local): mesmo fallback do frontend (teamLogo.ts). */
export const teamLogoFallback = (teamName: string): string =>
  `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(teamName.replace(/\s+/g, ''))}&backgroundColor=0b1520`;

/** Avatar para usuários cuja foto nos mocks é um asset local do frontend. */
export const userAvatarFallback = (nickname: string): string =>
  `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(nickname)}&backgroundColor=0b1520`;

/** Garante nickname único sem diferenciar maiúsculas (citext): duplicatas ganham sufixo _2, _3… */
export function uniqueNickname(nickname: string, taken: Set<string>): string {
  let candidate = nickname;
  for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) {
    candidate = `${nickname}_${n}`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

// ---------------------------------------------------------------------------------------
// Chave (bracket)
// ---------------------------------------------------------------------------------------

const ROUND_ORDER: Record<'winners' | 'losers', MockBracketRound[]> = {
  winners: ['OITAVAS', 'QUARTAS', 'SEMIFINAL', 'FINAL'],
  losers: ['LB_R1', 'LB_R2', 'LB_R3', 'LB_R4', 'LB_R5', 'LB_R6', 'LB_FINAL'],
};

export type MatchSlot = 'TEAM1' | 'TEAM2';

export interface BracketGameRef {
  id: string;
  round: MockBracketRound;
  bracketSide?: MockBracketSide;
  matchNumber: number;
  team1Id: string | null;
  team2Id: string | null;
  winnerId: string | null;
}

export interface BracketLink {
  nextMatchId: string;
  slot: MatchSlot;
}

export const sideOf = (game: Pick<BracketGameRef, 'round' | 'bracketSide'>): MockBracketSide =>
  game.round === 'GRAND_FINAL'
    ? 'grand'
    : (game.bracketSide ?? (game.round.startsWith('LB_') ? 'losers' : 'winners'));

const slotOfWinner = (winnerId: string | null, next: BracketGameRef): MatchSlot | null => {
  if (!winnerId) return null;
  if (next.team1Id === winnerId) return 'TEAM1';
  if (next.team2Id === winnerId) return 'TEAM2';
  return null;
};

/**
 * Liga cada partida à próxima (para onde vai o vencedor). Dentro de cada lado da chave, a
 * partida i de uma rodada alimenta a partida ⌊i/2⌋ da rodada seguinte (mesma regra do
 * bracketHelpers.ts do frontend). Se o vencedor já aparece na próxima partida, o slot segue
 * o dado; senão, i par → TEAM1, ímpar → TEAM2. Finais das chaves superior e inferior
 * alimentam a GRAND_FINAL (TEAM1 e TEAM2).
 */
export function linkBracket(games: BracketGameRef[]): Map<string, BracketLink> {
  const links = new Map<string, BracketLink>();

  for (const side of ['winners', 'losers'] as const) {
    const rounds = ROUND_ORDER[side]
      .map((round) =>
        games
          .filter((g) => g.round === round && sideOf(g) === side)
          .sort((a, b) => a.matchNumber - b.matchNumber),
      )
      .filter((round) => round.length > 0);

    rounds.forEach((current, r) => {
      const next = rounds[r + 1];
      if (!next) return;
      current.forEach((game, i) => {
        const target = next[Math.floor(i / 2)];
        if (!target) return;
        const slot = slotOfWinner(game.winnerId, target) ?? (i % 2 === 0 ? 'TEAM1' : 'TEAM2');
        links.set(game.id, { nextMatchId: target.id, slot });
      });
    });
  }

  const grandFinal = games.find((g) => g.round === 'GRAND_FINAL');
  if (grandFinal) {
    const winnersFinal = games.find((g) => g.round === 'FINAL' && sideOf(g) === 'winners');
    const losersFinal = games.find((g) => g.round === 'LB_FINAL');
    if (winnersFinal) links.set(winnersFinal.id, { nextMatchId: grandFinal.id, slot: 'TEAM1' });
    if (losersFinal) links.set(losersFinal.id, { nextMatchId: grandFinal.id, slot: 'TEAM2' });
  }

  return links;
}

/**
 * Colocações de uma chave de eliminação única já decidida: campeão 1º, vice 2º e quem caiu
 * numa rodada com N partidas fica em N+1º (semifinal 3º, quartas 5º, oitavas 9º).
 * Retorna mapa id do participante → colocação; vazio se a final não tiver vencedor.
 */
export function singleElimPlacements(games: BracketGameRef[]): Map<string, number> {
  const placements = new Map<string, number>();
  const final = games.find((g) => g.round === 'FINAL');
  if (!final?.winnerId) return placements;

  placements.set(final.winnerId, 1);
  for (const game of games) {
    if (!game.winnerId || !game.team1Id || !game.team2Id) continue;
    const loserId = game.winnerId === game.team1Id ? game.team2Id : game.team1Id;
    const matchesInRound = games.filter((g) => g.round === game.round).length;
    placements.set(loserId, matchesInRound + 1);
  }
  return placements;
}

// ---------------------------------------------------------------------------------------
// Formatos
// ---------------------------------------------------------------------------------------

export interface PhaseFormats {
  groupFormat: MockMatchFormat;
  knockoutFormat: MockMatchFormat;
  finalFormat: MockMatchFormat;
  winnersFinalFormat: MockMatchFormat | null;
  losersFinalFormat: MockMatchFormat | null;
}

/** Porta de resolveMatchFormatFromTournament (matchHelpers.ts do frontend). */
export function matchFormatFor(
  formats: PhaseFormats,
  isDoubleElim: boolean,
  phase: { stage: 'GROUP' } | { stage: 'BRACKET'; round: MockBracketRound },
): MockMatchFormat {
  if (phase.stage === 'GROUP') return formats.groupFormat;
  if (isDoubleElim && phase.round === 'FINAL') {
    return formats.winnersFinalFormat ?? formats.finalFormat;
  }
  if (isDoubleElim && phase.round === 'LB_FINAL') {
    return formats.losersFinalFormat ?? formats.finalFormat;
  }
  if (['FINAL', 'GRAND_FINAL', 'LB_FINAL'].includes(phase.round)) return formats.finalFormat;
  return formats.knockoutFormat;
}
