import {
  entryDisplay,
  entryDisplaySelect,
  type EntryDisplay,
} from '../../common/domain/tournament-entry';
import type { Prisma, TournamentStructure } from '../../generated/prisma/client';
import { resolvePhaseFormats } from '../tournament-engine/domain/phase-formats';
import { computeGroupStandings } from '../tournament-engine/domain/standings';
import { teamRefSelect, userRefSelect } from '../teams/team.mapper';
import { formatTierPrize, podiumPrizes, prizePlaceLabel } from './domain/prize-tiers';
import {
  DEFAULT_QUALIFY_PER_GROUP,
  isMixStructure,
  mixMaxPlayers,
} from './domain/tournament-settings';
import type {
  PlayerEntryView,
  TeamEntryView,
  TournamentDetail,
  TournamentMatchView,
  TournamentSummary,
} from './dto/tournament.dto';

export interface RegistrationCounts {
  teams: { registered: number; confirmed: number };
  players: { registered: number; confirmed: number };
}

const registrationsOf = (
  t: { structure: TournamentStructure; maxTeams: number; maxPlayers: number | null },
  counts: RegistrationCounts,
): TournamentSummary['registrations'] =>
  isMixStructure(t.structure)
    ? { ...counts.players, limit: mixMaxPlayers(t), unit: 'players' }
    : { ...counts.teams, limit: t.maxTeams, unit: 'teams' };

export const tournamentSummarySelect = {
  id: true,
  name: true,
  tag: true,
  bannerUrl: true,
  status: true,
  structure: true,
  startDate: true,
  endDate: true,
  prizePool: true,
  maxTeams: true,
  maxPlayers: true,
  championEntry: { select: entryDisplaySelect },
} satisfies Prisma.TournamentSelect;

export type TournamentSummaryRow = Prisma.TournamentGetPayload<{
  select: typeof tournamentSummarySelect;
}>;

export const toTournamentSummary = (
  t: TournamentSummaryRow,
  counts: RegistrationCounts,
): TournamentSummary => ({
  id: t.id,
  name: t.name,
  tag: t.tag,
  bannerUrl: t.bannerUrl,
  status: t.status,
  structure: t.structure,
  startDate: t.startDate.toISOString(),
  endDate: t.endDate.toISOString(),
  prizePool: t.prizePool,
  maxTeams: t.maxTeams,
  maxPlayers: t.maxPlayers,
  registrations: registrationsOf(t, counts),
  champion: t.championEntry ? entryDisplay(t.championEntry) : null,
});

const matchSelect = {
  id: true,
  matchNumber: true,
  stage: true,
  groupId: true,
  round: true,
  bracketSide: true,
  status: true,
  format: true,
  team1EntryId: true,
  team2EntryId: true,
  team1Score: true,
  team2Score: true,
  winnerEntryId: true,
  wo: true,
  isBye: true,
  scheduledAt: true,
  streamUrl: true,
  nextMatchId: true,
  nextMatchSlot: true,
  loserNextMatchId: true,
  loserNextMatchSlot: true,
} satisfies Prisma.MatchSelect;

export const teamEntryInclude = {
  team: { select: teamRefSelect },
  players: {
    orderBy: [{ user: { nickname: 'asc' } }, { userId: 'asc' }],
    include: { user: { select: userRefSelect } },
  },
  mixPlayers: {
    orderBy: [{ registeredAt: 'asc' }, { userId: 'asc' }],
    include: { user: { select: userRefSelect } },
  },
} satisfies Prisma.TournamentTeamEntryInclude;

export type TeamEntryRow = Prisma.TournamentTeamEntryGetPayload<{
  include: typeof teamEntryInclude;
}>;

/** Times MIX não têm escalação própria: o elenco são os jogadores sorteados (mixTeamEntryId). */
export const toTeamEntry = (e: TeamEntryRow): TeamEntryView => ({
  ...entryDisplay(e),
  team: e.team,
  isMixTeam: e.isMixTeam,
  seed: e.seed,
  confirmed: e.confirmed,
  registeredAt: e.registeredAt.toISOString(),
  lineup: e.isMixTeam
    ? e.mixPlayers.map((p) => p.user)
    : e.players.filter((p) => p.slot === 'LINEUP').map((p) => p.user),
  reserves: e.players.filter((p) => p.slot === 'RESERVA').map((p) => p.user),
});

export const playerEntryInclude = {
  user: { select: userRefSelect },
} satisfies Prisma.TournamentPlayerEntryInclude;

export type PlayerEntryRow = Prisma.TournamentPlayerEntryGetPayload<{
  include: typeof playerEntryInclude;
}>;

export const toPlayerEntry = (p: PlayerEntryRow): PlayerEntryView => ({
  user: p.user,
  confirmed: p.confirmed,
  registeredAt: p.registeredAt.toISOString(),
  mixTeamEntryId: p.mixTeamEntryId,
});

export const tournamentDetailInclude = {
  championEntry: { select: entryDisplaySelect },
  prizeTiers: { orderBy: [{ fromPlace: 'asc' }, { toPlace: 'asc' }] },
  ruleTopics: { orderBy: { order: 'asc' } },
  maps: { orderBy: { order: 'asc' }, include: { map: true } },
  entries: {
    orderBy: [{ seed: { sort: 'asc', nulls: 'last' } }, { registeredAt: 'asc' }, { id: 'asc' }],
    include: teamEntryInclude,
  },
  playerEntries: {
    orderBy: [{ registeredAt: 'asc' }, { userId: 'asc' }],
    include: playerEntryInclude,
  },
  groups: { orderBy: { order: 'asc' }, include: { teams: { select: { entryId: true } } } },
  matches: { orderBy: { matchNumber: 'asc' }, select: matchSelect },
} satisfies Prisma.TournamentInclude;

export type TournamentDetailRow = Prisma.TournamentGetPayload<{
  include: typeof tournamentDetailInclude;
}>;

export function toTournamentDetail(t: TournamentDetailRow): TournamentDetail {
  const displays = new Map<string, EntryDisplay>(t.entries.map((e) => [e.id, entryDisplay(e)]));
  const display = (entryId: string | null) => (entryId ? (displays.get(entryId) ?? null) : null);
  const tiers = t.prizeTiers;
  const formats = resolvePhaseFormats(t);

  const toMatch = (m: TournamentDetailRow['matches'][number]): TournamentMatchView => ({
    id: m.id,
    matchNumber: m.matchNumber,
    stage: m.stage,
    groupId: m.groupId,
    round: m.round,
    bracketSide: m.bracketSide,
    status: m.status,
    format: m.format,
    team1: display(m.team1EntryId),
    team2: display(m.team2EntryId),
    team1Score: m.team1Score,
    team2Score: m.team2Score,
    winnerEntryId: m.winnerEntryId,
    wo: m.wo,
    isBye: m.isBye,
    scheduledAt: m.scheduledAt?.toISOString() ?? null,
    streamUrl: m.streamUrl,
    nextMatchId: m.nextMatchId,
    nextMatchSlot: m.nextMatchSlot,
    loserNextMatchId: m.loserNextMatchId,
    loserNextMatchSlot: m.loserNextMatchSlot,
  });

  const counts: RegistrationCounts = {
    teams: {
      registered: t.entries.filter((e) => !e.isMixTeam).length,
      confirmed: t.entries.filter((e) => !e.isMixTeam && e.confirmed).length,
    },
    players: {
      registered: t.playerEntries.length,
      confirmed: t.playerEntries.filter((p) => p.confirmed).length,
    },
  };

  return {
    ...toTournamentSummary(t, counts),
    description: t.description,
    server: t.server,
    groupCount: t.groupCount,
    qualifyPerGroup: t.qualifyPerGroup,
    createdAt: t.createdAt.toISOString(),
    format: formats.knockout,
    phaseFormats: formats,
    prizeTiers: tiers.map((tier) => ({
      id: tier.id,
      type: tier.type,
      from: tier.fromPlace,
      to: tier.toPlace,
      reward: tier.reward,
      points: tier.points,
      label: prizePlaceLabel(tier),
      prize: formatTierPrize(tier),
    })),
    podiumPrizes: podiumPrizes(tiers),
    rules: t.ruleTopics.map((r) => ({ id: r.id, title: r.title, items: r.items })),
    maps: t.maps.map(({ map }) => ({
      id: map.id,
      name: map.name,
      imageUrl: map.imageUrl,
      active: map.active,
    })),
    entries: t.entries.map(toTeamEntry),
    playerEntries: t.playerEntries.map(toPlayerEntry),
    groups: t.groups.map((group) => {
      const members = group.teams.flatMap((gt) => {
        const entry = displays.get(gt.entryId);
        return entry ? [{ entryId: entry.entryId, name: entry.name }] : [];
      });
      const standings = computeGroupStandings(
        members,
        t.matches.filter((m) => m.groupId === group.id),
        t.qualifyPerGroup ?? DEFAULT_QUALIFY_PER_GROUP,
      );
      return {
        id: group.id,
        name: group.name,
        order: group.order,
        standings: standings.map(({ entryId, ...row }) => ({
          ...row,
          entry: displays.get(entryId)!,
        })),
      };
    }),
    matches: t.matches.filter((m) => m.stage === 'GROUP').map(toMatch),
    bracket: t.matches.filter((m) => m.stage === 'BRACKET').map(toMatch),
  };
}
