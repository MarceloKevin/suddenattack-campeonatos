import { seededRandom } from '../../../common/random/seeded-rng';
import { isBracketComplete } from './bracket';
import {
  distributeTeamsPerGroup,
  generateGroupMatches,
  generateGroups,
  groupQualifiers,
  isGroupStageComplete,
  resolveGroupCount,
} from './groups';
import { generateKnockoutBracket } from './knockout';
import { applyPrizeTiers, computeFinalPlacements } from './placements';
import { applyMatchResult } from './progression';
import { computeGroupStandings, toStandingMatch } from './standings';
import {
  bestSeed,
  byRound,
  expectEngineError,
  FORMATS,
  NOW,
  playAll,
  teams,
  winningScore,
} from './test-helpers';
import type { EngineMatch } from './types';

const rng = () => seededRandom('ab'.repeat(32));

describe('distribuição e quantidade de grupos', () => {
  it.each([
    [16, 3, [6, 5, 5]],
    [8, 2, [4, 4]],
    [5, 2, [3, 2]],
    [12, 4, [3, 3, 3, 3]],
    [0, 2, [0, 0]],
    [7, 0, [7]],
  ])('distributeTeamsPerGroup(%i, %i) = %j', (teamCount, groupCount, expected) => {
    expect(distributeTeamsPerGroup(teamCount, groupCount)).toEqual(expected);
  });

  it.each([
    [16, null, 4],
    [5, null, 2],
    [12, undefined, 3],
    [40, null, 8],
    [16, 1, 2],
    [16, 9, 8],
    [16, 3, 3],
  ])('resolveGroupCount(%i, %s) = %i', (teams, configured, expected) => {
    expect(resolveGroupCount(teams, configured)).toBe(expected);
  });
});

describe('generateGroups', () => {
  it.each([
    [4, 2],
    [5, 2],
    [8, 2],
    [12, 3],
    [16, 4],
  ])('%i times em %i grupos: rodízio após embaralhar', (n, groupCount) => {
    const groups = generateGroups(teams(n), groupCount, rng());
    expect(groups.map((g) => g.entryIds.length)).toEqual(distributeTeamsPerGroup(n, groupCount));
    expect(groups.map((g) => g.name)).toEqual(
      ['GRUPO A', 'GRUPO B', 'GRUPO C', 'GRUPO D'].slice(0, groupCount),
    );
    expect(groups.flatMap((g) => g.entryIds).sort()).toEqual([...teams(n)].sort());
    expect(generateGroups(teams(n), groupCount, rng())).toEqual(groups);
  });

  it('limita a 8 grupos e no mínimo 2', () => {
    expect(generateGroups(teams(20), 12, rng())).toHaveLength(8);
    expect(generateGroups(teams(4), 1, rng())).toHaveLength(2);
  });

  it('recusa grupos com menos de 2 times', () => {
    expectEngineError(() => generateGroups(teams(5), 3, rng()), 'GROUPS_NOT_ENOUGH_TEAMS', {
      min: 6,
      groups: 3,
    });
  });
});

describe('generateGroupMatches', () => {
  const groups = [
    { id: 'ga', name: 'GRUPO A', order: 0, entryIds: ['a1', 'a2', 'a3', 'a4'] },
    { id: 'gb', name: 'GRUPO B', order: 1, entryIds: ['b1', 'b2', 'b3'] },
  ];

  it('todos contra todos (n·(n−1)/2 por grupo), numerados em sequência', () => {
    const matches = generateGroupMatches(groups, 'MD1', { firstMatchNumber: 1 });
    expect(matches).toHaveLength(6 + 3);
    expect(matches.map((m) => m.matchNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(matches.slice(0, 3).map((m) => [m.team1, m.team2])).toEqual([
      ['a1', 'a2'],
      ['a1', 'a3'],
      ['a1', 'a4'],
    ]);
    expect(matches.every((m) => m.stage === 'GROUP' && m.format === 'MD1' && !m.next)).toBe(true);
    expect(matches.filter((m) => m.groupId === 'gb')).toHaveLength(3);
    const pairs = new Set(matches.map((m) => [m.team1, m.team2].sort().join('-')));
    expect(pairs.size).toBe(9);
  });

  it('agenda: um dia por grupo, horários alternados', () => {
    const matches = generateGroupMatches(groups, 'MD3', {
      schedule: { startDate: new Date('2026-11-05T03:00:00.000Z'), utcOffsetHours: 3 },
    });
    expect(matches.slice(0, 3).map((m) => m.scheduledAt!.toISOString())).toEqual([
      '2026-11-05T21:00:00.000Z',
      '2026-11-05T22:30:00.000Z',
      '2026-11-05T23:00:00.000Z',
    ]);
    expect(matches[6]!.scheduledAt!.toISOString()).toBe('2026-11-06T21:00:00.000Z');
    expect(matches[0]!.format).toBe('MD3');
  });

  it('fase de grupos completa só com todas as partidas encerradas', () => {
    const matches = generateGroupMatches(groups, 'MD1');
    expect(isGroupStageComplete([])).toBe(false);
    expect(isGroupStageComplete(matches)).toBe(false);
    const done = matches.map((m) => ({ ...m, status: 'COMPLETED' as const }));
    expect(isGroupStageComplete(done)).toBe(true);
  });
});

describe('groupQualifiers', () => {
  const ranking = [
    { order: 1, ranking: ['b1', 'b2', 'b3'] },
    { order: 0, ranking: ['a1', 'a2', 'a3'] },
  ];

  it('1º de cada grupo, depois os 2º…', () => {
    expect(groupQualifiers(ranking, 2, 16)).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(groupQualifiers(ranking, 3, 16)).toEqual(['a1', 'b1', 'a2', 'b2', 'a3', 'b3']);
  });

  it('respeita o máximo e grupos menores', () => {
    expect(groupQualifiers(ranking, 3, 4)).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(groupQualifiers([{ order: 0, ranking: ['x'] }, ...ranking], 2, 16)).toEqual([
      'x',
      'a1',
      'b1',
      'a2',
      'b2',
    ]);
  });
});

/** Grupos → classificação → mata-mata → colocações, como o fluxo do service. */
function runGroupsTournament(n: number, groupCount: number, qualify: number, double: boolean) {
  const groups = generateGroups(teams(n), groupCount, rng());
  let matches: EngineMatch[] = generateGroupMatches(groups, 'MD1');
  for (const match of [...matches]) {
    matches = applyMatchResult(
      matches,
      match.id,
      winningScore(match, bestSeed(match)),
      NOW,
    ).matches;
  }
  expect(isGroupStageComplete(matches)).toBe(true);

  const positions = groups.map((g) => ({
    order: g.order,
    ranking: computeGroupStandings(
      g.entryIds.map((entryId) => ({ entryId, name: entryId })),
      matches.filter((m) => m.groupId === g.id).map(toStandingMatch),
      qualify,
    ).map((row) => row.entryId),
  }));
  // O melhor seed vence todos os jogos do grupo: lidera com 3 pontos por partida.
  for (const group of groups) {
    const rows = computeGroupStandings(
      group.entryIds.map((entryId) => ({ entryId, name: entryId })),
      matches.filter((m) => m.groupId === group.id).map(toStandingMatch),
      qualify,
    );
    const best = [...group.entryIds].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))[0];
    expect(rows[0]).toMatchObject({
      entryId: best,
      wins: group.entryIds.length - 1,
      draws: 0,
      points: 3 * (group.entryIds.length - 1),
    });
  }
  const qualifiers = groupQualifiers(positions, qualify, 16);
  const bracket = generateKnockoutBracket(qualifiers, {
    structure: double ? 'groups_double_elim' : 'groups_single_elim',
    formats: FORMATS,
    firstMatchNumber: matches.length + 1,
  });
  const played = playAll([...matches, ...bracket]);
  return { groups, positions, qualifiers, bracket, ...played };
}

describe('grupos + mata-mata', () => {
  it('4 grupos de 4, 2 classificados: cruzamento 1º × 2º e colocações completas', () => {
    const { groups, qualifiers, bracket, matches, championHistory } = runGroupsTournament(
      16,
      4,
      2,
      false,
    );
    expect(qualifiers).toHaveLength(8);
    expect(bracket[0]!.matchNumber).toBe(4 * 6 + 1);
    const groupOf = (id: string) => groups.find((g) => g.entryIds.includes(id))!.id;
    for (const m of byRound(bracket, 'QUARTAS')) {
      expect(groupOf(m.team1!)).not.toBe(groupOf(m.team2!));
    }
    expect(championHistory.at(-1)).not.toBeNull();
    expect(isBracketComplete(matches)).toBe(true);

    const placements = computeFinalPlacements({
      matches,
      groups: groups.map((g, order) => ({
        order,
        ranking: computeGroupStandings(
          g.entryIds.map((entryId) => ({ entryId, name: entryId })),
          matches.filter((x) => x.groupId === g.id).map(toStandingMatch),
          2,
        ).map((r) => r.entryId),
      })),
    })!;
    expect(placements.map((p) => p.placement).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 3, 5, 5, 5, 5, 9, 9, 9, 9, 13, 13, 13, 13,
    ]);
    expect(placements.find((p) => p.placement === 1)!.entryId).toBe('t1');
  });

  it('3 grupos com dupla eliminação (6 classificados, BYEs para os 1º colocados)', () => {
    const { bracket, matches, championHistory } = runGroupsTournament(12, 3, 2, true);
    const firstRound = byRound(bracket, 'QUARTAS');
    expect(firstRound.filter((m) => m.isBye)).toHaveLength(2);
    expect(championHistory.at(-1)).toBe('t1');
    expect(isBracketComplete(matches)).toBe(true);
  });

  it('2 grupos, 1 classificado cada: final direta', () => {
    const { bracket, championHistory } = runGroupsTournament(4, 2, 1, false);
    expect(bracket.map((m) => m.round)).toEqual(['FINAL']);
    expect(championHistory.at(-1)).toBe('t1');
  });
});

describe('applyPrizeTiers', () => {
  const tiers = [
    { id: 'p1', fromPlace: 1, toPlace: 1, points: 100 },
    { id: 'p2', fromPlace: 2, toPlace: 3, points: 50 },
    { id: 'p5', fromPlace: 5, toPlace: 8, points: 10 },
  ];

  it('faixa single ou range pela colocação; empate leva a mesma faixa; sem faixa = 0', () => {
    expect(
      applyPrizeTiers(
        [
          { entryId: 'a', placement: 1 },
          { entryId: 'b', placement: 2 },
          { entryId: 'c', placement: 3 },
          { entryId: 'd', placement: 3 },
          { entryId: 'e', placement: 5 },
          { entryId: 'f', placement: 9 },
        ],
        tiers,
      ),
    ).toEqual([
      { entryId: 'a', placement: 1, prizeTierId: 'p1', points: 100 },
      { entryId: 'b', placement: 2, prizeTierId: 'p2', points: 50 },
      { entryId: 'c', placement: 3, prizeTierId: 'p2', points: 50 },
      { entryId: 'd', placement: 3, prizeTierId: 'p2', points: 50 },
      { entryId: 'e', placement: 5, prizeTierId: 'p5', points: 10 },
      { entryId: 'f', placement: 9, prizeTierId: null, points: 0 },
    ]);
  });
});
