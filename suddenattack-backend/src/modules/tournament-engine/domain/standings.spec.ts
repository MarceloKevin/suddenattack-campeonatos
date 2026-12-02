import { resolvePhaseFormats } from './phase-formats';
import { computeGroupStandings, type StandingMatch } from './standings';

const match = (
  team1EntryId: string,
  team2EntryId: string,
  team1Score: number,
  team2Score: number,
  overrides: Partial<StandingMatch> = {},
): StandingMatch => ({
  team1EntryId,
  team2EntryId,
  team1Score,
  team2Score,
  winnerEntryId:
    team1Score > team2Score ? team1EntryId : team2Score > team1Score ? team2EntryId : null,
  status: 'COMPLETED',
  isBye: false,
  ...overrides,
});

const entries = ['A', 'B', 'C', 'D'].map((id) => ({ entryId: id, name: `Time ${id}` }));

describe('computeGroupStandings', () => {
  it('soma vitórias (3), empates (1), rounds e ordena como o frontend', () => {
    const rows = computeGroupStandings(
      entries,
      [
        match('A', 'B', 13, 5),
        match('C', 'D', 13, 13),
        match('A', 'C', 13, 9),
        match('B', 'D', 13, 10),
      ],
      2,
    );

    expect(rows.map((r) => [r.entryId, r.points, r.roundDiff, r.position, r.qualifies])).toEqual([
      ['A', 6, 12, 1, true],
      ['B', 3, -5, 2, true],
      ['D', 1, -3, 3, false],
      ['C', 1, -4, 4, false],
    ]);
    expect(rows[2]).toMatchObject({
      played: 2,
      wins: 0,
      draws: 1,
      losses: 1,
      roundsFor: 23,
      roundsAgainst: 26,
    });
  });

  it('desempata por saldo e depois por rounds pró', () => {
    const rows = computeGroupStandings(
      entries.slice(0, 3),
      [match('A', 'B', 13, 11), match('C', 'A', 13, 3), match('B', 'C', 13, 12)],
      1,
    );

    // Todos com 3 pontos; saldos: C +9 (25-16), B -1 (24-25), A -8 (16-24).
    expect(rows.map((r) => r.entryId)).toEqual(['C', 'B', 'A']);
  });

  it('ignora partidas não concluídas, BYEs e times de fora do grupo', () => {
    const rows = computeGroupStandings(
      entries.slice(0, 2),
      [
        match('A', 'B', 13, 5, { status: 'SCHEDULED' }),
        match('A', 'B', 13, 0, { isBye: true }),
        match('A', 'X', 13, 0),
      ],
      2,
    );

    expect(rows.every((r) => r.played === 0 && r.points === 0)).toBe(true);
    expect(rows.map((r) => r.entryId)).toEqual(['A', 'B']);
  });
});

describe('resolvePhaseFormats', () => {
  it('finais superior/inferior herdam o formato da final quando não definidas', () => {
    expect(
      resolvePhaseFormats({
        groupFormat: 'MD1',
        knockoutFormat: 'MD3',
        finalFormat: 'MD5',
        winnersFinalFormat: null,
        losersFinalFormat: 'MD3',
      }),
    ).toEqual({
      groups: 'MD1',
      knockout: 'MD3',
      final: 'MD5',
      winnersFinal: 'MD5',
      losersFinal: 'MD3',
    });
  });
});
