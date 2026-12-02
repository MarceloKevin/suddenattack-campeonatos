import { entryDisplay, entryDisplaySelect } from '../../common/domain/tournament-entry';
import { parseSocialLinks } from '../../common/schemas/social-links';
import type { Prisma, RosterSlot } from '../../generated/prisma/client';
import { toApiStatus } from '../users/user.mapper';
import { placementLabel } from './domain/roster';
import type { MyInvite, TeamDetail, TeamMatch, TeamStats, TeamSummary } from './dto/team.dto';

export const userRefSelect = {
  id: true,
  nickname: true,
  name: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

export const teamRefSelect = {
  id: true,
  name: true,
  tag: true,
  logoUrl: true,
} satisfies Prisma.TeamSelect;

export const teamDetailInclude = {
  captain: { select: { id: true, nickname: true } },
  memberships: {
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    include: {
      user: {
        select: { ...userRefSelect, inGameRole: true, status: true, kdRatio: true },
      },
    },
  },
  invites: {
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'desc' },
    include: { user: { select: userRefSelect }, invitedBy: { select: userRefSelect } },
  },
} satisfies Prisma.TeamInclude;

export type TeamDetailRow = Prisma.TeamGetPayload<{ include: typeof teamDetailInclude }>;

export const teamHistorySelect = {
  placement: true,
  points: true,
  prizeTier: { select: { reward: true } },
  tournament: { select: { id: true, name: true, endDate: true } },
} satisfies Prisma.TournamentResultSelect;

export type TeamHistoryRow = Prisma.TournamentResultGetPayload<{
  select: typeof teamHistorySelect;
}>;

const SLOT_ORDER: Record<RosterSlot, number> = { LINEUP: 0, RESERVA: 1, FORA: 2 };

export function toTeamDetail(
  team: TeamDetailRow,
  history: TeamHistoryRow[],
  stats: TeamStats,
  viewerId: string | undefined,
): TeamDetail {
  const isCaptain = viewerId === team.captainId;
  const active = team.memberships.filter((m) => m.leftAt === null);
  const former = team.memberships
    .filter((m) => m.leftAt !== null)
    .sort((a, b) => (b.leftAt?.getTime() ?? 0) - (a.leftAt?.getTime() ?? 0));

  return {
    id: team.id,
    name: team.name,
    tag: team.tag,
    logoUrl: team.logoUrl,
    bannerUrl: team.bannerUrl,
    description: team.description,
    socialLinks: parseSocialLinks(team.socialLinks),
    maxMembers: team.maxMembers,
    createdAt: team.createdAt.toISOString(),
    captain: team.captain,
    members: active
      .sort(
        (a, b) =>
          Number(b.userId === team.captainId) - Number(a.userId === team.captainId) ||
          SLOT_ORDER[a.rosterSlot] - SLOT_ORDER[b.rosterSlot],
      )
      .map((m) => ({
        userId: m.userId,
        nickname: m.user.nickname,
        name: m.user.name,
        avatarUrl: m.user.avatarUrl,
        role: m.role,
        rosterSlot: m.rosterSlot,
        inGameRole: m.user.inGameRole,
        status: toApiStatus(m.user.status),
        kdRatio: m.user.kdRatio.toNumber(),
        joinedAt: m.joinedAt.toISOString(),
      })),
    formerMembers: former.map((m) => ({
      userId: m.userId,
      nickname: m.user.nickname,
      name: m.user.name,
      avatarUrl: m.user.avatarUrl,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
      leftAt: m.leftAt!.toISOString(),
      kickReason: isCaptain ? m.kickReason : null,
    })),
    history: history.map((h) => ({
      tournamentId: h.tournament.id,
      tournamentName: h.tournament.name,
      result: placementLabel(h.placement),
      placement: h.placement,
      points: h.points,
      prize: h.prizeTier?.reward || null,
      date: h.tournament.endDate.toISOString(),
    })),
    stats,
    invites: isCaptain
      ? team.invites.map((i) => ({
          id: i.id,
          user: i.user,
          invitedBy: i.invitedBy,
          createdAt: i.createdAt.toISOString(),
        }))
      : null,
  };
}

export const teamSummarySelect = {
  ...teamRefSelect,
  maxMembers: true,
  captain: { select: { id: true, nickname: true } },
  _count: {
    select: {
      memberships: { where: { leftAt: null } },
      tournamentEntries: { where: { result: { is: { placement: 1 } } } },
    },
  },
} satisfies Prisma.TeamSelect;

export type TeamSummaryRow = Prisma.TeamGetPayload<{ select: typeof teamSummarySelect }>;

export const toTeamSummary = (team: TeamSummaryRow): TeamSummary => ({
  id: team.id,
  name: team.name,
  tag: team.tag,
  logoUrl: team.logoUrl,
  maxMembers: team.maxMembers,
  membersCount: team._count.memberships,
  titles: team._count.tournamentEntries,
  captain: team.captain,
});

export const myInviteInclude = {
  team: { select: teamRefSelect },
  invitedBy: { select: userRefSelect },
} satisfies Prisma.TeamInviteInclude;

export const toMyInvite = (
  invite: Prisma.TeamInviteGetPayload<{ include: typeof myInviteInclude }>,
): MyInvite => ({
  id: invite.id,
  team: invite.team,
  invitedBy: invite.invitedBy,
  createdAt: invite.createdAt.toISOString(),
});

export const teamMatchSelect = {
  id: true,
  tournamentId: true,
  stage: true,
  round: true,
  status: true,
  format: true,
  team1EntryId: true,
  team2EntryId: true,
  team1Score: true,
  team2Score: true,
  winnerEntryId: true,
  scheduledAt: true,
  tournament: { select: { name: true } },
  group: { select: { name: true } },
  team1Entry: { select: entryDisplaySelect },
  team2Entry: { select: entryDisplaySelect },
  maps: {
    where: { status: 'PICKED' },
    orderBy: { order: 'asc' },
    select: { map: { select: { name: true } } },
  },
} satisfies Prisma.MatchSelect;

export type TeamMatchRow = Prisma.MatchGetPayload<{ select: typeof teamMatchSelect }>;

/** Partida na perspectiva do time (TeamMatchView do frontend), inclusive agendadas. */
export function toTeamMatch(row: TeamMatchRow, teamEntryIds: ReadonlySet<string>): TeamMatch {
  const isTeam1 = row.team1EntryId !== null && teamEntryIds.has(row.team1EntryId);
  const myEntryId = isTeam1 ? row.team1EntryId : row.team2EntryId;
  const opponent = isTeam1 ? row.team2Entry : row.team1Entry;
  const result =
    row.status !== 'COMPLETED'
      ? null
      : row.winnerEntryId === null
        ? 'EMPATE'
        : row.winnerEntryId === myEntryId
          ? 'VITÓRIA'
          : 'DERROTA';

  return {
    id: row.id,
    matchId: row.id,
    tournamentId: row.tournamentId,
    tournamentName: row.tournament.name,
    opponent: opponent ? entryDisplay(opponent) : null,
    result,
    myScore: isTeam1 ? row.team1Score : row.team2Score,
    opponentScore: isTeam1 ? row.team2Score : row.team1Score,
    map: row.maps.map((m) => m.map.name).join(' · ') || null,
    format: row.format,
    status: row.status,
    stage: row.stage,
    round: row.round,
    groupName: row.group?.name ?? null,
    date: row.scheduledAt?.toISOString() ?? null,
  };
}
