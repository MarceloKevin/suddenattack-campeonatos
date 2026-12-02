import {
  linkBracket,
  matchFormatFor,
  normalizeMapName,
  parseMockDate,
  saoPauloDate,
  singleElimPlacements,
  teamLogoFallback,
  timeOfDayBefore,
  uniqueNickname,
  type BracketGameRef,
  type PhaseFormats,
} from './convert';

const now = new Date('2026-10-31T21:00:00.000Z'); // 18:00 em São Paulo

describe('parseMockDate', () => {
  it.each([
    ['23/09/2026 14:32', '2026-09-23T17:32:00.000Z'],
    ['12/01/2026', '2026-01-12T03:00:00.000Z'],
    ['01 NOV 2026', '2026-11-01T03:00:00.000Z'],
    ['20 SET 2026 - 19:00', '2026-09-20T22:00:00.000Z'],
    ['Janeiro de 2026', '2026-01-01T03:00:00.000Z'],
    ['Março de 2026', '2026-03-01T03:00:00.000Z'],
    ['2026-10-31T20:08:00.000Z', '2026-10-31T20:08:00.000Z'],
  ])('converte "%s" para o fuso de São Paulo', (value, iso) => {
    expect(parseMockDate(value, { now })?.toISOString()).toBe(iso);
  });

  it('usa o ano de referência quando a data não tem ano', () => {
    expect(parseMockDate('20 MAI - 18:00', { now, year: 2026 })?.toISOString()).toBe(
      '2026-05-20T21:00:00.000Z',
    );
    expect(() => parseMockDate('20 MAI - 18:00', { now })).toThrow(/sem ano/);
  });

  it('"Hoje" e "Agora" viram o instante atual', () => {
    expect(parseMockDate('Hoje', { now })).toEqual(now);
    expect(parseMockDate('Agora', { now })).toEqual(now);
  });

  it.each([['A definir'], ['Encerrado'], [''], [undefined]])('"%s" vira null', (value) => {
    expect(parseMockDate(value, { now })).toBeNull();
  });

  it('falha em formato desconhecido em vez de inventar uma data', () => {
    expect(() => parseMockDate('semana que vem', { now })).toThrow(/formato desconhecido/);
    expect(() => parseMockDate('20 XYZ 2026', { now })).toThrow(/Mês desconhecido/);
  });
});

describe('timeOfDayBefore', () => {
  it('usa hoje quando o horário já passou', () => {
    expect(timeOfDayBefore('17:30', now)).toEqual(saoPauloDate(2026, 10, 31, 17, 30));
  });

  it('usa ontem quando o horário ainda não chegou', () => {
    expect(timeOfDayBefore('21:14', now)).toEqual(saoPauloDate(2026, 10, 30, 21, 14));
  });
});

describe('normalização', () => {
  it('normaliza nomes de mapa como o frontend', () => {
    expect(normalizeMapName('Old town')).toBe(normalizeMapName('old_town'));
    expect(normalizeMapName('Dragon-Road')).toBe('dragonroad');
  });

  it('gera nickname único sem diferenciar maiúsculas', () => {
    const taken = new Set<string>();
    expect(uniqueNickname('Fangz', taken)).toBe('Fangz');
    expect(uniqueNickname('FANGZ', taken)).toBe('FANGZ_2');
    expect(uniqueNickname('fangz', taken)).toBe('fangz_3');
  });

  it('gera logo externo para times sem imagem', () => {
    expect(teamLogoFallback('STORM TROOPERS')).toBe(
      'https://api.dicebear.com/9.x/shapes/svg?seed=STORMTROOPERS&backgroundColor=0b1520',
    );
  });
});

const game = (
  id: string,
  round: BracketGameRef['round'],
  matchNumber: number,
  team1Id: string | null,
  team2Id: string | null,
  winnerId: string | null = team1Id,
): BracketGameRef => ({ id, round, matchNumber, team1Id, team2Id, winnerId });

describe('linkBracket', () => {
  const bracket = [
    game('q1', 'QUARTAS', 1, 'A', 'B'),
    game('q2', 'QUARTAS', 2, 'C', 'D'),
    game('q3', 'QUARTAS', 3, 'E', 'F'),
    game('q4', 'QUARTAS', 4, 'G', 'H'),
    game('s1', 'SEMIFINAL', 5, 'A', 'C'),
    // Vencedor de q4 (G) aparece como time 1: o slot segue o dado.
    game('s2', 'SEMIFINAL', 6, 'G', 'E'),
    game('f', 'FINAL', 7, 'A', 'G'),
  ];

  it('liga cada partida à próxima rodada', () => {
    const links = linkBracket(bracket);

    expect(links.get('q1')).toEqual({ nextMatchId: 's1', slot: 'TEAM1' });
    expect(links.get('q2')).toEqual({ nextMatchId: 's1', slot: 'TEAM2' });
    expect(links.get('q3')).toEqual({ nextMatchId: 's2', slot: 'TEAM2' });
    expect(links.get('q4')).toEqual({ nextMatchId: 's2', slot: 'TEAM1' });
    expect(links.get('s1')).toEqual({ nextMatchId: 'f', slot: 'TEAM1' });
    expect(links.get('s2')).toEqual({ nextMatchId: 'f', slot: 'TEAM2' });
    expect(links.has('f')).toBe(false);
  });

  it('usa a posição quando a próxima partida ainda está "a definir"', () => {
    const links = linkBracket([
      game('s1', 'SEMIFINAL', 1, 'A', 'B', null),
      game('s2', 'SEMIFINAL', 2, 'C', 'D', null),
      game('f', 'FINAL', 3, null, null, null),
    ]);

    expect(links.get('s1')).toEqual({ nextMatchId: 'f', slot: 'TEAM1' });
    expect(links.get('s2')).toEqual({ nextMatchId: 'f', slot: 'TEAM2' });
  });

  it('liga as finais das chaves superior e inferior à grande final', () => {
    const links = linkBracket([
      { ...game('wf', 'FINAL', 1, 'A', 'B'), bracketSide: 'winners' },
      { ...game('lbf', 'LB_FINAL', 2, 'B', 'C'), bracketSide: 'losers' },
      { ...game('gf', 'GRAND_FINAL', 3, 'A', 'B'), bracketSide: 'grand' },
    ]);

    expect(links.get('wf')).toEqual({ nextMatchId: 'gf', slot: 'TEAM1' });
    expect(links.get('lbf')).toEqual({ nextMatchId: 'gf', slot: 'TEAM2' });
  });

  it('calcula as colocações da eliminação única', () => {
    const placements = singleElimPlacements(bracket);

    expect(Object.fromEntries(placements)).toEqual({
      A: 1,
      G: 2,
      C: 3,
      E: 3,
      B: 5,
      D: 5,
      F: 5,
      H: 5,
    });
  });

  it('não define colocações se a final não tem vencedor', () => {
    expect(singleElimPlacements([game('f', 'FINAL', 1, 'A', 'B', null)]).size).toBe(0);
  });
});

describe('matchFormatFor', () => {
  const formats: PhaseFormats = {
    groupFormat: 'MD1',
    knockoutFormat: 'MD3',
    finalFormat: 'MD5',
    winnersFinalFormat: null,
    losersFinalFormat: 'MD3',
  };

  it.each([
    [false, { stage: 'GROUP' as const }, 'MD1'],
    [false, { stage: 'BRACKET' as const, round: 'QUARTAS' as const }, 'MD3'],
    [false, { stage: 'BRACKET' as const, round: 'FINAL' as const }, 'MD5'],
    [true, { stage: 'BRACKET' as const, round: 'FINAL' as const }, 'MD5'],
    [true, { stage: 'BRACKET' as const, round: 'LB_FINAL' as const }, 'MD3'],
    [true, { stage: 'BRACKET' as const, round: 'GRAND_FINAL' as const }, 'MD5'],
  ])('dupla eliminação=%s, %o → %s', (isDouble, phase, expected) => {
    expect(matchFormatFor(formats, isDouble, phase)).toBe(expected);
  });
});
