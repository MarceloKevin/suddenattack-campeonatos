import '../../../config/zod-locale';
import {
  createTournamentSchema,
  mapIdsSchema,
  prizeTiersSchema,
  rulesSchema,
  updateTournamentSchema,
} from './tournament.dto';

const messages = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((i) => i.message) ?? [];

describe('prizeTiersSchema', () => {
  it('normaliza single (to = from) e range de uma colocação só', () => {
    const tiers = prizeTiersSchema.parse([
      { type: 'single', from: 1, to: 99, reward: 'R$ 500' },
      { type: 'range', from: 2, to: 2, points: 50 },
    ]);
    expect(tiers).toEqual([
      { type: 'single', fromPlace: 1, toPlace: 1, reward: 'R$ 500', points: 0 },
      { type: 'single', fromPlace: 2, toPlace: 2, reward: '', points: 50 },
    ]);
  });

  it('recusa faixas que repetem colocações', () => {
    const result = prizeTiersSchema.safeParse([
      { type: 'range', from: 1, to: 4, reward: 'Skin' },
      { type: 'single', from: 3, to: 3, points: 10 },
    ]);
    expect(messages(result)).toContain(
      'As faixas de premiação não podem repetir colocações (3º colocado em mais de uma faixa).',
    );
  });

  it('recusa range invertido, faixa vazia e lista vazia', () => {
    expect(
      messages(prizeTiersSchema.safeParse([{ type: 'range', from: 5, to: 3, reward: 'x' }])),
    ).toContain('A posição final deve ser maior ou igual à posição inicial.');
    expect(messages(prizeTiersSchema.safeParse([{ type: 'single', from: 1, to: 1 }]))).toContain(
      'Cada faixa precisa de um prêmio, de pontos de ranking ou dos dois.',
    );
    expect(messages(prizeTiersSchema.safeParse([]))).toContain(
      'Adicione ao menos uma premiação com prêmio ou pontos preenchidos.',
    );
  });
});

describe('rulesSchema e mapIdsSchema', () => {
  it('descarta tópicos e itens vazios', () => {
    expect(
      rulesSchema.parse([
        { title: ' Geral ', items: ['A', ' ', 'B'] },
        { title: '', items: ['ignorado'] },
        { title: 'Vazio', items: [] },
      ]),
    ).toEqual([{ title: 'Geral', items: ['A', 'B'] }]);
    expect(messages(rulesSchema.safeParse([{ title: 'X', items: [''] }]))).toContain(
      'Adicione ao menos um tópico com título e uma regra.',
    );
  });

  it('exige ao menos um mapa e sem repetição', () => {
    expect(messages(mapIdsSchema.safeParse([]))).toContain(
      'Selecione ao menos um mapa para o torneio.',
    );
    expect(messages(mapIdsSchema.safeParse(['m1', 'm1']))).toContain('Mapa repetido no pool.');
  });
});

describe('createTournamentSchema / updateTournamentSchema', () => {
  const base = {
    name: 'Copa',
    startDate: '2026-11-05',
    endDate: '2026-11-06T20:00:00-03:00',
    maxTeams: 8,
    prizeTiers: [{ type: 'single', from: 1, to: 1, reward: 'R$ 100' }],
  };

  it('aplica padrões e normaliza a TAG', () => {
    const dto = createTournamentSchema.parse({ ...base, tag: 'copa1' });
    expect(dto).toMatchObject({ status: 'draft', structure: 'single_elim', tag: 'COPA1' });
  });

  it('recusa campos desconhecidos, nome vazio, data inválida e status além de open', () => {
    expect(createTournamentSchema.safeParse({ ...base, champion: 'x' }).success).toBe(false);
    expect(messages(createTournamentSchema.safeParse({ ...base, name: '  ' }))).toContain(
      'Informe o nome do torneio.',
    );
    expect(messages(createTournamentSchema.safeParse({ ...base, startDate: '05/11' }))).toContain(
      'Informe uma data válida (AAAA-MM-DD ou ISO 8601).',
    );
    expect(createTournamentSchema.safeParse({ ...base, status: 'active' }).success).toBe(false);
  });

  it('PATCH exige ao menos um campo e aceita null para apagar', () => {
    expect(messages(updateTournamentSchema.safeParse({}))).toContain('Informe ao menos um campo.');
    expect(updateTournamentSchema.parse({ description: null, groupCount: null })).toEqual({
      description: null,
      groupCount: null,
    });
  });
});
