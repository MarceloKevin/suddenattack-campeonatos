import type { AuthUser } from '../../common/auth/auth-user';
import { entryDisplay } from '../../common/domain/tournament-entry';
import type { Prisma } from '../../generated/prisma/client';
import { userRefSelect } from '../teams/team.mapper';
import { matchPermissions } from './domain/match-permissions';
import { MatchRuleError, type MatchFormat } from './domain/match-rules';
import { playedMapsOf, seriesScore } from './domain/series';
import { vetoState, type VetoState } from './domain/veto';
import type { ChatMessageView, MatchDetail } from './dto/match.dto';
import { viewerContext } from './match-context';

const mapSelect = { id: true, name: true, imageUrl: true } satisfies Prisma.GameMapSelect;
const playerSelect = { ...userRefSelect, inGameRole: true } satisfies Prisma.UserSelect;

const entryDetailSelect = {
  id: true,
  teamId: true,
  seed: true,
  isMixTeam: true,
  team: { select: { name: true, tag: true, logoUrl: true, captainId: true } },
  players: {
    orderBy: [{ user: { nickname: 'asc' } }, { userId: 'asc' }],
    select: { userId: true, slot: true, user: { select: playerSelect } },
  },
  mixPlayers: {
    orderBy: [{ registeredAt: 'asc' }, { userId: 'asc' }],
    select: { userId: true, user: { select: playerSelect } },
  },
} satisfies Prisma.TournamentTeamEntrySelect;

export const matchDetailInclude = {
  tournament: {
    select: {
      id: true,
      name: true,
      tag: true,
      bannerUrl: true,
      status: true,
      maps: { orderBy: { order: 'asc' }, select: { map: { select: mapSelect } } },
    },
  },
  group: { select: { id: true, name: true } },
  team1Entry: { select: entryDetailSelect },
  team2Entry: { select: entryDetailSelect },
  maps: { orderBy: { order: 'asc' }, include: { map: { select: mapSelect } } },
  evidence: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { uploadedBy: { select: userRefSelect } },
  },
  adminCalledBy: { select: userRefSelect },
  adminCallResolvedBy: { select: userRefSelect },
} satisfies Prisma.MatchInclude;

export type MatchDetailRow = Prisma.MatchGetPayload<{ include: typeof matchDetailInclude }>;
type EntryRow = NonNullable<MatchDetailRow['team1Entry']>;

const iso = (date: Date | null) => date?.toISOString() ?? null;

function toSide(entry: EntryRow | null): MatchDetail['team1'] {
  if (!entry) return null;
  const captainId = entry.team?.captainId ?? null;
  const player = (user: EntryRow['players'][number]['user']) => ({
    ...user,
    isCaptain: user.id === captainId,
  });
  return {
    ...entryDisplay(entry),
    isMixTeam: entry.isMixTeam,
    lineup: entry.isMixTeam
      ? entry.mixPlayers.map((p) => player(p.user))
      : entry.players.filter((p) => p.slot === 'LINEUP').map((p) => player(p.user)),
    reserves: entry.players.filter((p) => p.slot === 'RESERVA').map((p) => player(p.user)),
  };
}

/** Estado do veto; null quando o pool não comporta a série (veto desabilitado). */
export function safeVetoState(
  format: MatchFormat,
  pool: readonly string[],
  decisions: Parameters<typeof vetoState>[2],
): VetoState | null {
  try {
    return vetoState(format, pool, decisions);
  } catch (error) {
    if (error instanceof MatchRuleError) return null;
    throw error;
  }
}

export function toMatchDetail(row: MatchDetailRow, viewer?: AuthUser): MatchDetail {
  const pool = row.tournament.maps.map((m) => m.map);
  const decisions = row.maps.map((m) => ({
    mapId: m.mapId,
    order: m.order,
    status: m.status === 'AVAILABLE' ? ('NOT_PLAYED' as const) : m.status,
    pickedBy: m.pickedBy,
    team1Score: m.team1Score,
    team2Score: m.team2Score,
  }));
  const mapsById = new Map([...pool, ...row.maps.map((m) => m.map)].map((m) => [m.id, m]));
  const bothTeams = Boolean(row.team1EntryId && row.team2EntryId);
  const veto =
    bothTeams && !row.isBye
      ? safeVetoState(
          row.format,
          pool.map((m) => m.id),
          decisions,
        )
      : null;

  const played = playedMapsOf(decisions);
  let notPlayed: number[] = [];
  try {
    notPlayed = seriesScore(row.format, played).notPlayed;
  } catch {
    // Dados antigos podem não respeitar a ordem; os mapas aparecem como estão.
  }

  const decisionByMap = new Map(decisions.map((d) => [d.mapId, d]));
  const vetoMaps = [
    ...pool,
    ...row.maps.map((m) => m.map).filter((m) => !pool.some((p) => p.id === m.id)),
  ].map((map) => {
    const decision = decisionByMap.get(map.id);
    return {
      map,
      status: decision?.status ?? ('AVAILABLE' as const),
      pickedBy: decision?.pickedBy ?? null,
      order: decision?.order ?? null,
    };
  });

  const viewerCtx = viewerContext(row, viewer);
  return {
    id: row.id,
    tournament: {
      id: row.tournament.id,
      name: row.tournament.name,
      tag: row.tournament.tag,
      bannerUrl: row.tournament.bannerUrl,
      status: row.tournament.status,
    },
    matchNumber: row.matchNumber,
    stage: row.stage,
    round: row.round,
    bracketSide: row.bracketSide,
    group: row.group,
    status: row.status,
    format: row.format,
    wo: row.wo,
    isBye: row.isBye,
    scheduledAt: iso(row.scheduledAt),
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
    streamUrl: row.streamUrl,
    server: row.server,
    team1: toSide(row.team1Entry),
    team2: toSide(row.team2Entry),
    team1Score: row.team1Score,
    team2Score: row.team2Score,
    winnerEntryId: row.winnerEntryId,
    veto: {
      enabled: veto !== null,
      complete: veto?.complete ?? false,
      turn: veto?.turn ?? null,
      maps: vetoMaps,
    },
    playedMaps: played.map((m) => ({
      number: m.number,
      map: mapsById.get(m.mapId)!,
      status:
        notPlayed.includes(m.number) || decisionByMap.get(m.mapId)?.status === 'NOT_PLAYED'
          ? ('NOT_PLAYED' as const)
          : ('PICKED' as const),
      pickedBy: m.pickedBy,
      team1Score: m.team1Score,
      team2Score: m.team2Score,
    })),
    evidence: row.evidence.map((e) => ({
      id: e.id,
      imageUrl: e.imageUrl,
      comment: e.comment,
      uploadedBy: e.uploadedBy,
      createdAt: e.createdAt.toISOString(),
    })),
    adminCall: {
      status: row.adminCallResolvedAt ? 'resolved' : row.adminCalledAt ? 'pending' : 'none',
      calledAt: iso(row.adminCalledAt),
      calledBy: row.adminCalledBy,
      resolvedAt: iso(row.adminCallResolvedAt),
      resolvedBy: row.adminCallResolvedBy,
    },
    permissions: matchPermissions(viewerCtx, {
      bothTeamsDefined: bothTeams,
      isBye: row.isBye,
      completed: row.status === 'COMPLETED',
      adminCalled: row.adminCalledAt !== null,
      vetoTurn: veto?.turn ?? null,
    }),
  };
}

export const chatMessageInclude = {
  user: { select: { ...userRefSelect, userType: true } },
} satisfies Prisma.MatchChatMessageInclude;

type ChatRow = Prisma.MatchChatMessageGetPayload<{ include: typeof chatMessageInclude }>;

export const toChatMessage = (
  m: ChatRow,
  isAdmin: (type: NonNullable<ChatRow['user']>['userType']) => boolean,
): ChatMessageView => ({
  id: m.id,
  user: m.user
    ? { id: m.user.id, nickname: m.user.nickname, name: m.user.name, avatarUrl: m.user.avatarUrl }
    : null,
  isAdmin: m.user ? isAdmin(m.user.userType) : false,
  system: m.system,
  text: m.text,
  createdAt: m.createdAt.toISOString(),
});
