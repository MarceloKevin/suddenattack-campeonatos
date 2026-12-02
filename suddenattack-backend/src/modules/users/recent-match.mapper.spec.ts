import type { RecentMatchRow } from './recent-match.mapper';
import { toRecentMatch } from './recent-match.mapper';

const entry = (
  id: string,
  team: { name: string; tag: string } | null,
  seed: number | null = null,
) => ({
  id,
  teamId: team ? `team-${id}` : null,
  seed,
  team: team && { ...team, logoUrl: `https://cdn/${id}.png` },
});

const row = (overrides: Partial<RecentMatchRow> = {}): RecentMatchRow => ({
  id: 'match-1',
  tournamentId: 'tour-1',
  team1EntryId: 'e-frost',
  team2EntryId: 'e-dw',
  team1Score: 2,
  team2Score: 1,
  winnerEntryId: 'e-frost',
  format: 'MD3',
  scheduledAt: new Date('2026-09-20T22:00:00.000Z'),
  completedAt: null,
  createdAt: new Date('2026-09-01T00:00:00.000Z'),
  tournament: { name: 'SUDDEN ATTACK CUP #01' },
  team1Entry: entry('e-frost', { name: 'teamfrost', tag: 'frost' }),
  team2Entry: entry('e-dw', { name: 'DARK WOLVES', tag: 'DW' }),
  maps: [{ map: { name: 'Crossport' } }, { map: { name: 'DragonRoad' } }],
  ...overrides,
});

describe('toRecentMatch', () => {
  it('monta a partida na perspectiva do time 1', () => {
    expect(toRecentMatch(row(), new Set(['e-frost']))).toEqual({
      id: 'match-1',
      matchId: 'match-1',
      tournamentId: 'tour-1',
      tournamentName: 'SUDDEN ATTACK CUP #01',
      opponent: {
        entryId: 'e-dw',
        teamId: 'team-e-dw',
        name: 'DARK WOLVES',
        tag: 'DW',
        logoUrl: 'https://cdn/e-dw.png',
      },
      result: 'VITÓRIA',
      myScore: 2,
      opponentScore: 1,
      map: 'Crossport · DragonRoad',
      format: 'MD3',
      date: '2026-09-20T22:00:00.000Z',
      duration: null,
    });
  });

  it('inverte placar e adversário para quem estava no time 2', () => {
    const match = toRecentMatch(row(), new Set(['e-dw']));

    expect(match).toMatchObject({
      result: 'DERROTA',
      myScore: 1,
      opponentScore: 2,
      opponent: { name: 'teamfrost' },
    });
  });

  it('empate em fase de grupos, sem mapa e sem data agendada', () => {
    const match = toRecentMatch(
      row({
        winnerEntryId: null,
        maps: [],
        scheduledAt: null,
        completedAt: new Date('2026-05-20T21:40:00.000Z'),
      }),
      new Set(['e-frost']),
    );

    expect(match).toMatchObject({
      result: 'EMPATE',
      map: null,
      date: '2026-05-20T21:40:00.000Z',
    });
  });

  it('adversário sorteado no MIX aparece como "MIX #n"', () => {
    const match = toRecentMatch(
      row({ team2EntryId: 'e-mix', team2Entry: entry('e-mix', null, 3) }),
      new Set(['e-frost']),
    );

    expect(match.opponent).toEqual({
      entryId: 'e-mix',
      teamId: null,
      name: 'MIX #3',
      tag: 'MIX3',
      logoUrl: null,
    });
  });
});
