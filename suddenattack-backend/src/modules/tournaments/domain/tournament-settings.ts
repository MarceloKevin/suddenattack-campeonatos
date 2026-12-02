import { saoPauloDate } from '../../../common/domain/sao-paulo-time';
import type { TournamentStatus, TournamentStructure } from '../../../generated/prisma/client';

export const MIX_TEAM_SIZE = 5;
export const MIX_MIN_PLAYERS = MIX_TEAM_SIZE * 2;

/** getMixMaxPlayers do frontend. */
export const mixMaxPlayers = (t: { maxPlayers: number | null; maxTeams: number }) =>
  t.maxPlayers ?? t.maxTeams * MIX_TEAM_SIZE;
export const DEFAULT_GROUP_COUNT = 4;
export const DEFAULT_QUALIFY_PER_GROUP = 2;

export const isMixStructure = (s: TournamentStructure) => s === 'mix_single_elim';
export const isGroupsStructure = (s: TournamentStructure) =>
  s === 'groups_single_elim' || s === 'groups_double_elim';
export const isDoubleElimStructure = (s: TournamentStructure) =>
  s === 'double_elim' || s === 'groups_double_elim';

export interface TournamentShape {
  structure: TournamentStructure;
  maxTeams: number;
  maxPlayers: number | null;
  groupCount: number | null;
  qualifyPerGroup: number | null;
  startDate: Date;
  endDate: Date;
}

/**
 * Regras que dependem de mais de um campo (o resto é validado no DTO). Devolve a mensagem do
 * primeiro problema ou null.
 */
export function settingsViolation(shape: TournamentShape): string | null {
  if (shape.endDate < shape.startDate) {
    return 'A data de término deve ser igual ou posterior à data de início.';
  }

  if (isMixStructure(shape.structure)) {
    if (shape.maxPlayers === null || shape.maxPlayers < MIX_MIN_PLAYERS) {
      return `Informe o limite de jogadores do MIX (mínimo ${MIX_MIN_PLAYERS}).`;
    }
  } else if (shape.maxPlayers !== null) {
    return 'O limite de jogadores (maxPlayers) só vale para torneios MIX.';
  }

  if (!isGroupsStructure(shape.structure)) {
    if (shape.groupCount !== null || shape.qualifyPerGroup !== null) {
      return 'Quantidade de grupos e classificados por grupo só valem em estruturas com fase de grupos.';
    }
    return null;
  }

  const groupCount = shape.groupCount ?? DEFAULT_GROUP_COUNT;
  const qualify = shape.qualifyPerGroup ?? DEFAULT_QUALIFY_PER_GROUP;
  if (groupCount * 2 > shape.maxTeams) {
    return `Com ${shape.maxTeams} times cabem no máximo ${Math.floor(shape.maxTeams / 2)} grupos (2 times por grupo).`;
  }
  if (qualify >= Math.ceil(shape.maxTeams / groupCount)) {
    return 'Os classificados por grupo precisam ser menos que os times de cada grupo.';
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------------------

export const STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: 'Rascunho',
  open: 'Inscrições abertas',
  active: 'Em andamento',
  finished: 'Encerrado',
};

/** draft → open → active → finished; open pode voltar a rascunho; finished é final. */
const TRANSITIONS: Record<TournamentStatus, readonly TournamentStatus[]> = {
  draft: ['open'],
  open: ['draft', 'active'],
  active: ['finished'],
  finished: [],
};

export const canTransition = (from: TournamentStatus, to: TournamentStatus): boolean =>
  TRANSITIONS[from].includes(to);

// ---------------------------------------------------------------------------------------
// Datas e TAG
// ---------------------------------------------------------------------------------------

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Aceita "2026-11-05" (campos de data do frontend, horário de Brasília: início do dia para a
 * abertura, fim do dia para o término) ou ISO 8601 completo.
 */
export function parseTournamentDate(value: string, edge: 'start' | 'end'): Date {
  const match = DATE_ONLY.exec(value);
  if (!match) return new Date(value);
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  return edge === 'start' ? saoPauloDate(y, m, d) : saoPauloDate(y, m, d, 23, 59, 59, 999);
}

/** TAG padrão como no EditTournament: nome em maiúsculas, sem espaços, até 8 caracteres. */
export const defaultTournamentTag = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 8) || 'TOUR';
