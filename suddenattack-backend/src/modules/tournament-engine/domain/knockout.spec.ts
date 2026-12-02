import { bracketMatches, decisiveMatch, isBracketComplete } from './bracket';
import { losersRoundName, losersRoundSizes } from './double-elim';
import { generateKnockoutBracket, seedOrder } from './knockout';
import { computeFinalPlacements } from './placements';
import { nextPowerOfTwo, seedPositions, winnersRounds } from './single-elim';
import {
  byId,
  byRound,
  championOf,
  expectEngineError,
  FORMATS,
  nextPlayable,
  playAll,
  teams,
} from './test-helpers';
import { EngineError, type EngineMatch, type TournamentStructure } from './types';

const SIZES = [2, 3, 4, 5, 8, 12, 16] as const;
const generate = (
  n: number,
  structure: TournamentStructure = 'single_elim',
  firstMatchNumber = 1,
) => generateKnockoutBracket(teams(n), { structure, formats: FORMATS, firstMatchNumber });

const linksAreConsistent = (matches: EngineMatch[]) => {
  const ids = new Set(matches.map((m) => m.id));
  const targets = new Set<string>();
  for (const m of matches) {
    for (const link of [m.next, m.loserNext]) {
      if (!link) continue;
      expect(ids.has(link.matchId)).toBe(true);
      expect(link.matchId).not.toBe(m.id);
      const key = `${link.matchId}:${link.slot}`;
      // Cada vaga é alimentada por no máximo uma partida.
      expect(targets.has(key)).toBe(false);
      targets.add(key);
    }
  }
};

describe('utilidades da chave', () => {
  it.each([
    [1, 1],
    [2, 2],
    [3, 4],
    [5, 8],
    [12, 16],
    [16, 16],
  ])('nextPowerOfTwo(%i) = %i', (n, expected) => expect(nextPowerOfTwo(n)).toBe(expected));

  it('semeadura padrão: melhores seeds só se cruzam no fim', () => {
    expect(seedPositions(2)).toEqual([1, 2]);
    expect(seedPositions(4)).toEqual([1, 4, 2, 3]);
    expect(seedPositions(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seedPositions(16)).toHaveLength(16);
    expect(new Set(seedPositions(16)).size).toBe(16);
  });

  it('nomes das rodadas por tamanho (bracketRoundForSize)', () => {
    expect(winnersRounds(2)).toEqual(['FINAL']);
    expect(winnersRounds(4)).toEqual(['SEMIFINAL', 'FINAL']);
    expect(winnersRounds(8)).toEqual(['QUARTAS', 'SEMIFINAL', 'FINAL']);
    expect(winnersRounds(16)).toEqual(['OITAVAS', 'QUARTAS', 'SEMIFINAL', 'FINAL']);
  });

  it('chave inferior: tamanhos e nomes (getLosersRoundSizes / losersRoundName)', () => {
    expect(losersRoundSizes(4)).toEqual([1, 1]);
    expect(losersRoundSizes(8)).toEqual([2, 2, 1, 1]);
    expect(losersRoundSizes(16)).toEqual([4, 4, 2, 2, 1, 1]);
    expect(losersRoundName(0, 2)).toBe('LB_R1');
    expect(losersRoundName(1, 2)).toBe('LB_FINAL');
    expect(losersRoundName(4, 6)).toBe('LB_R5');
    expect(losersRoundName(9, 12)).toBe('LB_R6');
  });

  it('seedOrder: seeds definidas primeiro; o resto embaralhado pelo RNG', () => {
    const entries = [
      { id: 'a', seed: null },
      { id: 'b', seed: 2 },
      { id: 'c', seed: null },
      { id: 'd', seed: 1 },
      { id: 'e', seed: null },
    ];
    const order = seedOrder(entries, () => 0);
    expect(order.slice(0, 2)).toEqual(['d', 'b']);
    expect([...order.slice(2)].sort()).toEqual(['a', 'c', 'e']);
    expect(seedOrder(entries, () => 0)).toEqual(order);
    expect(seedOrder(entries, () => 0.99)).not.toEqual(order);
  });

  it('recusa menos de 2 ou mais de 16 times', () => {
    expect(() => generate(1)).toThrow(EngineError);
    expectEngineError(() => generate(1), 'NOT_ENOUGH_TEAMS', { min: 2 });
    expectEngineError(() => generate(17), 'BRACKET_TOO_LARGE', { max: 16 });
  });
});

describe.each(SIZES)('eliminação simples com %i times', (n) => {
  const size = nextPowerOfTwo(n);
  const matches = generate(n, 'single_elim', 11);

  it('estrutura: size − 1 partidas numeradas em sequência, links coerentes', () => {
    expect(matches).toHaveLength(size - 1);
    expect(matches.map((m) => m.matchNumber)).toEqual(
      Array.from({ length: size - 1 }, (_, i) => 11 + i),
    );
    expect(matches.every((m) => m.stage === 'BRACKET' && m.bracketSide === 'winners')).toBe(true);
    expect(matches.every((m) => m.loserNext === null)).toBe(true);
    linksAreConsistent(matches);
    expect(decisiveMatch(matches)?.round).toBe('FINAL');
    expect(decisiveMatch(matches)?.next).toBeNull();
  });

  it('primeira rodada: cada time uma vez; BYE nunca contra BYE e o time avança', () => {
    const first = byRound(matches, winnersRounds(size)[0]!);
    const placed = first.flatMap((m) => [m.team1, m.team2]).filter(Boolean);
    expect([...placed].sort()).toEqual([...teams(n)].sort());
    const byes = first.filter((m) => m.isBye);
    expect(byes).toHaveLength(size - n);
    for (const bye of byes) {
      expect(bye.status).toBe('COMPLETED');
      expect([bye.team1, bye.team2].filter(Boolean)).toHaveLength(1);
      expect(bye.winner).toBe(bye.team1 ?? bye.team2);
      const target = byId(matches, bye.next!.matchId);
      expect(bye.next!.slot === 'TEAM1' ? target.team1 : target.team2).toBe(bye.winner);
    }
    // Os BYEs caem nos melhores seeds.
    expect(byes.map((b) => b.winner).sort()).toEqual(teams(size - n).sort());
  });

  it('formatos: final MD5, demais rodadas MD3', () => {
    for (const m of matches) expect(m.format).toBe(m.round === 'FINAL' ? 'MD5' : 'MD3');
  });

  it('campeão só no fim: melhor seed vence tudo', () => {
    expect(championOf(matches)).toBeNull();
    const { matches: done, championHistory } = playAll(matches);
    expect(championHistory.slice(0, -1).every((c) => c === null)).toBe(true);
    expect(championHistory.at(-1)).toBe('t1');
    expect(isBracketComplete(done)).toBe(true);
    expect(nextPlayable(done)).toBeUndefined();
    expect(done.every((m) => m.status === 'COMPLETED')).toBe(true);
    // Cada time perde no máximo uma vez; o campeão nunca.
    const losses = new Map<string, number>();
    for (const m of done.filter((x) => !x.isBye)) {
      const loser = m.winner === m.team1 ? m.team2! : m.team1!;
      losses.set(loser, (losses.get(loser) ?? 0) + 1);
    }
    expect(Math.max(...losses.values())).toBe(1);
    expect(losses.has('t1')).toBe(false);
    expect(losses.size).toBe(n - 1);
  });
});

describe.each(SIZES)('dupla eliminação com %i times', (n) => {
  const size = nextPowerOfTwo(n);
  const matches = generate(n, 'double_elim');
  const losers = matches.filter((m) => m.bracketSide === 'losers');

  it('estrutura: superior + inferior + grande final, links coerentes', () => {
    const lbCount = size >= 4 ? size - 2 : 0;
    expect(matches).toHaveLength(size - 1 + lbCount + 1);
    expect(losers).toHaveLength(lbCount);
    linksAreConsistent(matches);
    const gf = byRound(matches, 'GRAND_FINAL')[0]!;
    expect(gf).toMatchObject({ bracketSide: 'grand', next: null, loserNext: null, format: 'MD5' });
    expect(decisiveMatch(matches)).toBe(gf);
    const wbFinal = byRound(matches, 'FINAL')[0]!;
    expect(wbFinal.next).toEqual({ matchId: gf.id, slot: 'TEAM1' });
    expect(wbFinal.format).toBe('MD3');
    // Toda partida da chave superior tem destino para o perdedor.
    expect(matches.filter((m) => m.bracketSide === 'winners').every((m) => m.loserNext)).toBe(true);
    if (size >= 4) {
      const lbFinal = byRound(matches, 'LB_FINAL')[0]!;
      expect(lbFinal.next).toEqual({ matchId: gf.id, slot: 'TEAM2' });
      expect(wbFinal.loserNext).toEqual({ matchId: lbFinal.id, slot: 'TEAM2' });
      expect(lbFinal.format).toBe('MD3');
    } else {
      expect(wbFinal.loserNext).toEqual({ matchId: gf.id, slot: 'TEAM2' });
    }
  });

  it('cada time perde no máximo duas vezes; campeão só depois da grande final', () => {
    const { matches: done, championHistory } = playAll(matches);
    expect(championHistory.slice(0, -1).every((c) => c === null)).toBe(true);
    expect(championHistory.at(-1)).toBe('t1');
    expect(byRound(done, 'GRAND_FINAL')[0]!.winner).toBe('t1');
    expect(done.every((m) => m.status === 'COMPLETED')).toBe(true);
    const losses = new Map<string, number>();
    for (const m of done.filter((x) => !x.isBye)) {
      const loser = m.winner === m.team1 ? m.team2! : m.team1!;
      losses.set(loser, (losses.get(loser) ?? 0) + 1);
    }
    expect(Math.max(...losses.values())).toBe(2);
    expect(losses.has('t1')).toBe(false);
    // Todos menos o campeão foram eliminados (duas derrotas).
    expect([...losses.values()].filter((v) => v === 2)).toHaveLength(n - 1);
  });

  it('o finalista da inferior pode vencer a grande final', () => {
    const { matches: done } = playAll(matches, (m) =>
      m.round === 'GRAND_FINAL'
        ? 'TEAM2'
        : m.team1 === 't1' || m.team2 === 't1'
          ? m.team1 === 't1'
            ? 'TEAM1'
            : 'TEAM2'
          : 'TEAM1',
    );
    const gf = byRound(done, 'GRAND_FINAL')[0]!;
    expect(championOf(done)).toBe(gf.team2);
    expect(gf.team1).toBe('t1');
  });
});

describe('dupla eliminação: detalhes da chave inferior', () => {
  it('8 times: perdedores da 1ª rodada em pares; rodada de entrada invertida', () => {
    const m = generate(8, 'double_elim');
    const wb1 = byRound(m, 'QUARTAS');
    const wb2 = byRound(m, 'SEMIFINAL');
    const lb1 = byRound(m, 'LB_R1');
    const lb2 = byRound(m, 'LB_R2');
    expect(wb1.map((x) => x.loserNext)).toEqual([
      { matchId: lb1[0]!.id, slot: 'TEAM1' },
      { matchId: lb1[0]!.id, slot: 'TEAM2' },
      { matchId: lb1[1]!.id, slot: 'TEAM1' },
      { matchId: lb1[1]!.id, slot: 'TEAM2' },
    ]);
    expect(wb2.map((x) => x.loserNext)).toEqual([
      { matchId: lb2[1]!.id, slot: 'TEAM2' },
      { matchId: lb2[0]!.id, slot: 'TEAM2' },
    ]);
    expect(lb1.map((x) => x.next)).toEqual([
      { matchId: lb2[0]!.id, slot: 'TEAM1' },
      { matchId: lb2[1]!.id, slot: 'TEAM1' },
    ]);
    expect(byRound(m, 'LB_R3')[0]!.id).toBe(lb2[0]!.next!.matchId);
    expect(m.map((x) => x.round)).toEqual([
      'QUARTAS',
      'QUARTAS',
      'QUARTAS',
      'QUARTAS',
      'SEMIFINAL',
      'SEMIFINAL',
      'FINAL',
      'LB_R1',
      'LB_R1',
      'LB_R2',
      'LB_R2',
      'LB_R3',
      'LB_FINAL',
      'GRAND_FINAL',
    ]);
    expect(m.map((x) => x.id.split('-')[0])).toEqual([
      'wb',
      'wb',
      'wb',
      'wb',
      'wb',
      'wb',
      'wb',
      'lb',
      'lb',
      'lb',
      'lb',
      'lb',
      'lb',
      'gf',
    ]);
  });

  it('16 times: rodadas LB_R1…LB_R5 + LB_FINAL', () => {
    const m = generate(16, 'double_elim');
    expect([...new Set(m.filter((x) => x.bracketSide === 'losers').map((x) => x.round))]).toEqual([
      'LB_R1',
      'LB_R2',
      'LB_R3',
      'LB_R4',
      'LB_R5',
      'LB_FINAL',
    ]);
  });

  it('3 times: o perdedor da 1ª rodada passa direto (BYE na inferior)', () => {
    const start = generate(3, 'double_elim');
    const [bye, real] = byRound(start, 'SEMIFINAL');
    expect(bye).toMatchObject({ isBye: true, winner: 't1' });
    const lb1 = byRound(start, 'LB_R1')[0]!;
    expect(lb1.status).toBe('SCHEDULED');
    const { matches } = playAll(start.slice(), () => 'TEAM1');
    const lb1After = byId(matches, lb1.id);
    expect(lb1After).toMatchObject({ isBye: true, status: 'COMPLETED', winner: real!.team2 });
    expect(byRound(matches, 'LB_FINAL')[0]!.team1).toBe(real!.team2);
  });

  it('5 times: BYE duplo na inferior é encerrado sem vencedor e propaga', () => {
    const start = generate(5, 'double_elim');
    const lb1 = byRound(start, 'LB_R1');
    // QUARTAS: 1×BYE, 4×5, 2×BYE, 3×BYE → a 2ª partida da LB_R1 só recebe BYEs.
    expect(lb1[1]).toMatchObject({ status: 'COMPLETED', isBye: true, winner: null });
    const { matches } = playAll(start);
    expect(championOf(matches)).toBe('t1');
    const lb2 = byRound(matches, 'LB_R2');
    expect(lb2.some((x) => x.isBye)).toBe(true);
  });

  it('2 times: final superior e grande final entre os mesmos times', () => {
    const start = generate(2, 'double_elim');
    expect(start.map((x) => x.round)).toEqual(['FINAL', 'GRAND_FINAL']);
    const { matches, championHistory } = playAll(start, () => 'TEAM2');
    expect(championHistory).toEqual([null, 't1']);
    expect(byRound(matches, 'GRAND_FINAL')[0]).toMatchObject({ team1: 't2', team2: 't1' });
  });
});

describe('agenda e formatos', () => {
  const schedule = { startDate: new Date('2026-11-05T03:00:00.000Z'), utcOffsetHours: 3 };

  it('mata-mata: dias por rodada e horários 18h/19h30/20h (Brasília)', () => {
    const m = generateKnockoutBracket(teams(8), {
      structure: 'single_elim',
      formats: FORMATS,
      schedule,
    });
    const quartas = byRound(m, 'QUARTAS').map((x) => x.scheduledAt!.toISOString());
    expect(quartas).toEqual([
      '2026-11-07T21:00:00.000Z',
      '2026-11-07T22:30:00.000Z',
      '2026-11-07T23:00:00.000Z',
      '2026-11-07T21:30:00.000Z',
    ]);
    expect(byRound(m, 'FINAL')[0]!.scheduledAt!.toISOString()).toBe('2026-11-11T21:00:00.000Z');
  });

  it('dupla eliminação usa winnersFinal/losersFinal/final', () => {
    const m = generateKnockoutBracket(teams(4), {
      structure: 'groups_double_elim',
      formats: { ...FORMATS, winnersFinal: 'MD1', losersFinal: 'MD5', final: 'MD3' },
    });
    expect(Object.fromEntries(m.map((x) => [x.round, x.format]))).toEqual({
      SEMIFINAL: 'MD3',
      FINAL: 'MD1',
      LB_R1: 'MD3',
      LB_FINAL: 'MD5',
      GRAND_FINAL: 'MD3',
    });
    expect(m[0]!.scheduledAt).toBeNull();
  });

  it('MIX usa eliminação simples', () => {
    const m = generateKnockoutBracket(teams(4), { structure: 'mix_single_elim', formats: FORMATS });
    expect(bracketMatches(m)).toHaveLength(3);
    expect(m.every((x) => x.id.startsWith('b-'))).toBe(true);
  });
});

describe('colocações finais', () => {
  const placementsFor = (n: number, structure: TournamentStructure) => {
    const { matches } = playAll(generate(n, structure));
    return computeFinalPlacements({ matches })!
      .map((p) => p.placement)
      .sort((a, b) => a - b);
  };

  it.each([
    [2, 'single_elim', [1, 2]],
    [3, 'single_elim', [1, 2, 3]],
    [4, 'single_elim', [1, 2, 3, 3]],
    [5, 'single_elim', [1, 2, 3, 3, 5]],
    [8, 'single_elim', [1, 2, 3, 3, 5, 5, 5, 5]],
    [12, 'single_elim', [1, 2, 3, 3, 5, 5, 5, 5, 9, 9, 9, 9]],
    [16, 'single_elim', [1, 2, 3, 3, 5, 5, 5, 5, 9, 9, 9, 9, 9, 9, 9, 9]],
    [2, 'double_elim', [1, 2]],
    [3, 'double_elim', [1, 2, 3]],
    [4, 'double_elim', [1, 2, 3, 4]],
    [8, 'double_elim', [1, 2, 3, 4, 5, 5, 7, 7]],
    [16, 'double_elim', [1, 2, 3, 4, 5, 5, 7, 7, 9, 9, 9, 9, 13, 13, 13, 13]],
  ] as const)('%i times, %s → %j', (n, structure, expected) => {
    expect(placementsFor(n, structure)).toEqual(expected);
  });

  it('sem campeão não há colocação', () => {
    expect(computeFinalPlacements({ matches: generate(4) })).toBeNull();
    expect(computeFinalPlacements({ matches: [] })).toBeNull();
  });
});
