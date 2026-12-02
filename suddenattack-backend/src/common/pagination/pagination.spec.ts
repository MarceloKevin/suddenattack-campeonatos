import { cursorArgs, encodeCursor, paginationQuerySchema, toPage } from './pagination';

describe('paginação por cursor', () => {
  it('limit padrão 20, máximo 100', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ cursor: undefined, limit: 20 });
    expect(paginationQuerySchema.parse({ limit: '5' }).limit).toBe(5);
    expect(paginationQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });

  it('o cursor é opaco e volta para o id', () => {
    const query = paginationQuerySchema.parse({ cursor: encodeCursor('cmabc123'), limit: '2' });

    expect(query.cursor).toBe('cmabc123');
    expect(cursorArgs(query)).toEqual({ take: 3, cursor: { id: 'cmabc123' }, skip: 1 });
    expect(cursorArgs({ limit: 2, cursor: undefined })).toEqual({ take: 3 });
  });

  it('monta a página e o próximo cursor', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

    expect(toPage(rows, { limit: 2, cursor: undefined }, (r) => r.id)).toEqual({
      items: ['a', 'b'],
      nextCursor: encodeCursor('b'),
    });
    expect(toPage(rows.slice(0, 2), { limit: 2, cursor: undefined }, (r) => r.id)).toEqual({
      items: ['a', 'b'],
      nextCursor: null,
    });
  });
});
