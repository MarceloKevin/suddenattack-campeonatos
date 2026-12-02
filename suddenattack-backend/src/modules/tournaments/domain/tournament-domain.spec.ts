import {
  findOverlappingPlace,
  formatTierPrize,
  normalizePrizeTier,
  podiumPrizes,
  prizePlaceLabel,
  type PrizeTierInput,
} from './prize-tiers';
import {
  canTransition,
  defaultTournamentTag,
  parseTournamentDate,
  settingsViolation,
  type TournamentShape,
} from './tournament-settings';

const tier = (fromPlace: number, toPlace: number, reward = '', points = 0): PrizeTierInput => ({
  type: fromPlace === toPlace ? 'single' : 'range',
  fromPlace,
  toPlace,
  reward,
  points,
});

describe('faixas de premiação', () => {
  it('detecta colocações repetidas entre faixas', () => {
    expect(
      findOverlappingPlace([tier(1, 1), tier(2, 2), tier(3, 3), tier(4, 8), tier(9, 32)]),
    ).toBeNull();
    expect(findOverlappingPlace([tier(4, 8), tier(1, 1), tier(8, 16)])).toBe(8);
    expect(findOverlappingPlace([tier(1, 1), tier(1, 1)])).toBe(1);
    expect(findOverlappingPlace([tier(2, 5), tier(3, 3)])).toBe(3);
  });

  it('faixa de uma colocação vira "single"', () => {
    expect(normalizePrizeTier({ ...tier(4, 4), type: 'range' })).toMatchObject({
      type: 'single',
      toPlace: 4,
    });
    expect(normalizePrizeTier({ ...tier(1, 9), type: 'single' })).toMatchObject({ toPlace: 1 });
  });

  it('formata prêmio e colocação como o frontend', () => {
    expect(formatTierPrize({ reward: ' R$ 300 ', points: 100 })).toBe('R$ 300 + 100 pontos');
    expect(formatTierPrize({ reward: '', points: 1 })).toBe('1 ponto');
    expect(prizePlaceLabel(tier(1, 1))).toBe('1º COLOCADO');
    expect(prizePlaceLabel(tier(4, 8))).toBe('4º AO 8º COLOCADO');
  });

  it('pódio derivado das faixas', () => {
    expect(podiumPrizes([tier(1, 1, 'R$ 1.000', 100), tier(2, 3, '', 50)])).toEqual({
      first: 'R$ 1.000 + 100 pontos',
      second: '50 pontos',
      third: '50 pontos',
    });
    expect(podiumPrizes([tier(1, 1, 'Troféu')]).second).toBeNull();
  });
});

describe('settingsViolation', () => {
  const base: TournamentShape = {
    structure: 'single_elim',
    maxTeams: 16,
    maxPlayers: null,
    groupCount: null,
    qualifyPerGroup: null,
    startDate: new Date('2026-11-05T03:00:00Z'),
    endDate: new Date('2026-11-15T02:59:59Z'),
  };

  it('configuração válida', () => {
    expect(settingsViolation(base)).toBeNull();
    expect(
      settingsViolation({
        ...base,
        structure: 'groups_single_elim',
        groupCount: 4,
        qualifyPerGroup: 2,
      }),
    ).toBeNull();
    expect(
      settingsViolation({ ...base, structure: 'mix_single_elim', maxTeams: 5, maxPlayers: 25 }),
    ).toBeNull();
  });

  it.each([
    [
      { endDate: new Date('2026-11-01T00:00:00Z') },
      'A data de término deve ser igual ou posterior à data de início.',
    ],
    [{ maxPlayers: 20 }, 'O limite de jogadores (maxPlayers) só vale para torneios MIX.'],
    [
      { structure: 'mix_single_elim' as const },
      'Informe o limite de jogadores do MIX (mínimo 10).',
    ],
    [
      { structure: 'mix_single_elim' as const, maxPlayers: 9 },
      'Informe o limite de jogadores do MIX (mínimo 10).',
    ],
    [
      { groupCount: 4 },
      'Quantidade de grupos e classificados por grupo só valem em estruturas com fase de grupos.',
    ],
    [
      { qualifyPerGroup: 2 },
      'Quantidade de grupos e classificados por grupo só valem em estruturas com fase de grupos.',
    ],
    [
      { structure: 'groups_double_elim' as const, maxTeams: 6, groupCount: 4 },
      'Com 6 times cabem no máximo 3 grupos (2 times por grupo).',
    ],
    [
      { structure: 'groups_single_elim' as const, maxTeams: 8, groupCount: 4, qualifyPerGroup: 2 },
      'Os classificados por grupo precisam ser menos que os times de cada grupo.',
    ],
  ])('recusa %o', (overrides, message) => {
    expect(settingsViolation({ ...base, ...overrides })).toBe(message);
  });
});

describe('status', () => {
  it.each([
    ['draft', 'open', true],
    ['open', 'active', true],
    ['active', 'finished', true],
    ['open', 'draft', true],
    ['draft', 'active', false],
    ['draft', 'finished', false],
    ['open', 'finished', false],
    ['active', 'open', false],
    ['active', 'draft', false],
    ['finished', 'active', false],
    ['finished', 'open', false],
    ['finished', 'draft', false],
  ] as const)('%s → %s: %s', (from, to, allowed) => {
    expect(canTransition(from, to)).toBe(allowed);
  });
});

describe('datas e TAG', () => {
  it('data sem hora usa o início ou o fim do dia em Brasília', () => {
    expect(parseTournamentDate('2026-11-05', 'start').toISOString()).toBe(
      '2026-11-05T03:00:00.000Z',
    );
    expect(parseTournamentDate('2026-11-15', 'end').toISOString()).toBe('2026-11-16T02:59:59.999Z');
    expect(parseTournamentDate('2026-11-05T22:00:00.000Z', 'start').toISOString()).toBe(
      '2026-11-05T22:00:00.000Z',
    );
  });

  it('TAG padrão a partir do nome', () => {
    expect(defaultTournamentTag('Sudden Attack Cup #02')).toBe('SUDDENAT');
    expect(defaultTournamentTag('Copa Ação')).toBe('COPAACAO');
    expect(defaultTournamentTag('###')).toBe('TOUR');
  });
});
