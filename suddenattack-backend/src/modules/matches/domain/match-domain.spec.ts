import { matchPermissions, vetoSideFor, type ViewerContext } from './match-permissions';
import type { MatchFormat, MatchRuleCode } from './match-rules';
import { assertMapScore, playedMapsOf, seriesScore, type PlayedMap } from './series';
import { applyVetoAction, vetoSequence, vetoState, type VetoDecision } from './veto';

const POOL = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];

const expectRule = (fn: () => unknown, code: MatchRuleCode) => {
  let error: unknown;
  try {
    fn();
  } catch (e) {
    error = e;
  }
  expect(error).toMatchObject({ name: 'MatchRuleError', code });
};

/** Executa o veto inteiro escolhendo sempre o primeiro mapa livre. */
function runVeto(format: MatchFormat, pool: string[]) {
  let decisions: VetoDecision[] = [];
  for (let guard = 0; guard < 20; guard += 1) {
    const { turn, available } = vetoState(format, pool, decisions);
    if (!turn) break;
    decisions = [
      ...decisions,
      ...applyVetoAction(format, pool, decisions, {
        mapId: available[0]!,
        action: turn.action,
        side: turn.side,
      }),
    ];
  }
  return decisions;
}

describe('vetoSequence', () => {
  it.each<[MatchFormat, number, string]>([
    ['MD1', 7, 'ban ban ban ban ban ban'],
    ['MD3', 7, 'ban ban pick pick ban ban'],
    ['MD5', 7, 'ban ban pick pick pick pick'],
    ['MD1', 1, 'pick'],
    ['MD1', 2, 'ban'],
    ['MD3', 3, 'pick pick'],
    ['MD3', 4, 'ban pick pick'],
    ['MD3', 5, 'ban ban pick pick'],
    ['MD5', 5, 'pick pick pick pick'],
    ['MD5', 9, 'ban ban pick pick pick pick ban ban'],
  ])('%s com pool de %i → %s', (format, size, expected) => {
    expect(vetoSequence(format, size).join(' ')).toBe(expected);
  });

  it('pool menor que a série é recusado', () => {
    expectRule(() => vetoSequence('MD3', 2), 'VETO_POOL_TOO_SMALL');
    expectRule(() => vetoSequence('MD5', 4), 'VETO_POOL_TOO_SMALL');
    expectRule(() => vetoSequence('MD1', 0), 'VETO_POOL_TOO_SMALL');
  });
});

describe('veto completo', () => {
  it.each<[MatchFormat, number, number]>([
    ['MD1', 7, 1],
    ['MD3', 7, 3],
    ['MD5', 7, 5],
    ['MD3', 3, 3],
    ['MD1', 1, 1],
  ])('%s, pool %i: todos os mapas decididos e %i para jogar', (format, size, toPlay) => {
    const pool = POOL.slice(0, size);
    const decisions = runVeto(format, pool);
    expect(decisions).toHaveLength(size);
    expect(decisions.map((d) => d.order)).toEqual(Array.from({ length: size }, (_, i) => i + 1));
    expect(vetoState(format, pool, decisions)).toEqual({
      turn: null,
      complete: true,
      available: [],
    });
    expect(
      playedMapsOf(decisions.map((d) => ({ ...d, team1Score: null, team2Score: null }))),
    ).toHaveLength(toPlay);
  });

  it('MD3: lados alternam a partir do time 1; picks registram o lado; o decisivo não tem lado', () => {
    const decisions = runVeto('MD3', POOL);
    expect(decisions.map((d) => [d.status, d.pickedBy])).toEqual([
      ['BANNED_TEAM1', null],
      ['BANNED_TEAM2', null],
      ['PICKED', 'TEAM1'],
      ['PICKED', 'TEAM2'],
      ['BANNED_TEAM1', null],
      ['BANNED_TEAM2', null],
      ['PICKED', null],
    ]);
  });
});

describe('applyVetoAction', () => {
  const start = vetoState('MD3', POOL, []);

  it('primeira vez: time 1 bane', () => {
    expect(start).toEqual({
      turn: { step: 1, action: 'ban', side: 'TEAM1' },
      complete: false,
      available: POOL,
    });
  });

  it('erros: lado errado, ação errada, mapa fora do pool, mapa já usado, veto encerrado', () => {
    expectRule(
      () => applyVetoAction('MD3', POOL, [], { mapId: 'm1', action: 'ban', side: 'TEAM2' }),
      'VETO_NOT_YOUR_TURN',
    );
    expectRule(
      () => applyVetoAction('MD3', POOL, [], { mapId: 'm1', action: 'pick', side: 'TEAM1' }),
      'VETO_WRONG_ACTION',
    );
    expectRule(
      () => applyVetoAction('MD3', POOL, [], { mapId: 'x', action: 'ban', side: 'TEAM1' }),
      'VETO_MAP_NOT_IN_POOL',
    );
    const one = applyVetoAction('MD3', POOL, [], { mapId: 'm1', action: 'ban', side: 'TEAM1' });
    expectRule(
      () => applyVetoAction('MD3', POOL, one, { mapId: 'm1', action: 'ban', side: 'TEAM2' }),
      'VETO_MAP_TAKEN',
    );
    const done = runVeto('MD3', POOL);
    expectRule(
      () => applyVetoAction('MD3', POOL, done, { mapId: 'm1', action: 'ban', side: 'TEAM1' }),
      'VETO_COMPLETE',
    );
  });
});

const map = (number: number, s1: number | null, s2: number | null): PlayedMap => ({
  number,
  mapId: `m${number}`,
  pickedBy: null,
  team1Score: s1,
  team2Score: s2,
});

describe('seriesScore', () => {
  it('MD3 2 × 0: série decidida, 3º mapa não jogado, placar em mapas', () => {
    expect(seriesScore('MD3', [map(1, 13, 7), map(2, 13, 11), map(3, null, null)])).toEqual({
      team1Wins: 2,
      team2Wins: 0,
      winner: 'TEAM1',
      score1: 2,
      score2: 0,
      notPlayed: [3],
    });
  });

  it('MD3 parcial 1 × 1 e virada 1 × 2', () => {
    expect(seriesScore('MD3', [map(1, 13, 7), map(2, 5, 13), map(3, null, null)])).toMatchObject({
      team1Wins: 1,
      team2Wins: 1,
      winner: null,
      notPlayed: [],
    });
    expect(seriesScore('MD3', [map(1, 13, 7), map(2, 5, 13), map(3, 9, 13)])).toMatchObject({
      winner: 'TEAM2',
      score1: 1,
      score2: 2,
    });
  });

  it('MD1: o placar da partida são os rounds do mapa', () => {
    expect(seriesScore('MD1', [map(1, 13, 16)])).toMatchObject({
      winner: 'TEAM2',
      score1: 13,
      score2: 16,
    });
    expect(seriesScore('MD1', [map(1, null, null)])).toMatchObject({
      winner: null,
      score1: 0,
      score2: 0,
    });
  });

  it('MD5 3 × 1', () => {
    expect(
      seriesScore('MD5', [
        map(1, 13, 1),
        map(2, 2, 13),
        map(3, 13, 3),
        map(4, 13, 4),
        map(5, null, null),
      ]),
    ).toMatchObject({ winner: 'TEAM1', score1: 3, score2: 1, notPlayed: [5] });
  });

  it('recusa buraco e mapa depois da série decidida', () => {
    expectRule(
      () => seriesScore('MD3', [map(1, null, null), map(2, 13, 2)]),
      'MAP_PREVIOUS_UNSCORED',
    );
    expectRule(
      () => seriesScore('MD3', [map(1, 13, 2), map(2, 13, 2), map(3, 13, 2)]),
      'MAP_AFTER_DECIDED',
    );
  });

  it('assertMapScore: sem empate, inteiros de 0 a 99', () => {
    expect(() => assertMapScore(13, 7)).not.toThrow();
    expectRule(() => assertMapScore(7, 7), 'MAP_DRAW');
    expectRule(() => assertMapScore(-1, 7), 'MAP_INVALID_SCORE');
    expectRule(() => assertMapScore(100, 7), 'MAP_INVALID_SCORE');
    expectRule(() => assertMapScore(1.5, 7), 'MAP_INVALID_SCORE');
  });

  it('playedMapsOf: só picks, em ordem do veto, numerados', () => {
    const played = playedMapsOf([
      { mapId: 'a', order: 3, status: 'PICKED', pickedBy: 'TEAM1', team1Score: 13, team2Score: 2 },
      {
        mapId: 'b',
        order: 1,
        status: 'BANNED_TEAM1',
        pickedBy: null,
        team1Score: null,
        team2Score: null,
      },
      {
        mapId: 'c',
        order: 7,
        status: 'PICKED',
        pickedBy: null,
        team1Score: null,
        team2Score: null,
      },
      {
        mapId: 'd',
        order: 5,
        status: 'NOT_PLAYED',
        pickedBy: null,
        team1Score: null,
        team2Score: null,
      },
    ]);
    expect(played.map((m) => [m.number, m.mapId])).toEqual([
      [1, 'a'],
      [2, 'd'],
      [3, 'c'],
    ]);
  });
});

describe('matchPermissions', () => {
  const viewer = (overrides: Partial<ViewerContext> = {}): ViewerContext => ({
    isAdmin: false,
    playerSlot: null,
    captainSlot: null,
    ...overrides,
  });
  const match = {
    bothTeamsDefined: true,
    isBye: false,
    completed: false,
    adminCalled: false,
    vetoTurn: { step: 1, action: 'ban' as const, side: 'TEAM1' as const },
  };

  it.each([
    ['visitante', viewer(), [false, false, false, false, false]],
    ['jogador escalado', viewer({ playerSlot: 'TEAM2' }), [true, true, false, true, false]],
    [
      'capitão da vez',
      viewer({ playerSlot: 'TEAM1', captainSlot: 'TEAM1' }),
      [true, true, false, true, true],
    ],
    [
      'capitão do outro lado',
      viewer({ playerSlot: 'TEAM2', captainSlot: 'TEAM2' }),
      [true, true, false, true, false],
    ],
    ['admin', viewer({ isAdmin: true }), [true, true, true, false, true]],
  ] as const)(
    '%s',
    (_label, who, [canChat, canUploadEvidence, canManage, canCallAdmin, canVeto]) => {
      expect(matchPermissions(who, match)).toEqual({
        canChat,
        canUploadEvidence,
        canManage,
        canCallAdmin,
        canVeto,
      });
    },
  );

  it('admin já chamado, partida sem confronto ou encerrada', () => {
    const player = viewer({ playerSlot: 'TEAM1', captainSlot: 'TEAM1' });
    expect(matchPermissions(player, { ...match, adminCalled: true }).canCallAdmin).toBe(false);
    expect(matchPermissions(player, { ...match, bothTeamsDefined: false })).toMatchObject({
      canChat: false,
      canUploadEvidence: false,
      canVeto: false,
    });
    expect(matchPermissions(player, { ...match, completed: true }).canVeto).toBe(false);
    expect(matchPermissions(player, { ...match, vetoTurn: null }).canVeto).toBe(false);
  });

  it('vetoSideFor: capitão usa o próprio lado; admin, o lado da vez', () => {
    const turn = { step: 2, action: 'ban' as const, side: 'TEAM2' as const };
    expect(vetoSideFor(viewer({ captainSlot: 'TEAM1' }), turn)).toBe('TEAM1');
    expect(vetoSideFor(viewer({ isAdmin: true }), turn)).toBe('TEAM2');
    expect(vetoSideFor(viewer(), turn)).toBeNull();
  });
});
