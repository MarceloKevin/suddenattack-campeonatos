import type { Prisma } from '../../generated/prisma/client';

/** Campos de uma inscrição necessários para exibi-la (nome/tag/logo vêm do Team). */
export const entryDisplaySelect = {
  id: true,
  teamId: true,
  seed: true,
  team: { select: { name: true, tag: true, logoUrl: true } },
} satisfies Prisma.TournamentTeamEntrySelect;

export type EntryDisplayRow = Prisma.TournamentTeamEntryGetPayload<{
  select: typeof entryDisplaySelect;
}>;

export interface EntryDisplay {
  entryId: string;
  teamId: string | null;
  name: string;
  tag: string;
  logoUrl: string | null;
}

/** Inscrição como exibida: o time, ou "MIX #<seed>" para times sorteados no MIX. */
export const entryDisplay = (entry: EntryDisplayRow): EntryDisplay => ({
  entryId: entry.id,
  teamId: entry.teamId,
  ...(entry.team
    ? { name: entry.team.name, tag: entry.team.tag, logoUrl: entry.team.logoUrl }
    : { name: `MIX #${entry.seed ?? '?'}`, tag: `MIX${entry.seed ?? ''}`, logoUrl: null }),
});
