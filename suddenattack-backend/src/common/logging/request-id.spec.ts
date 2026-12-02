import { resolveRequestId } from './request-id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('resolveRequestId', () => {
  it('reaproveita o x-request-id recebido', () => {
    expect(resolveRequestId({ headers: { 'x-request-id': 'abc-123.def_4' } })).toBe(
      'abc-123.def_4',
    );
  });

  it('gera um UUID quando o header não existe', () => {
    expect(resolveRequestId({ headers: {} })).toMatch(UUID);
  });

  it.each([['com espaço'], ['<script>'], ['x'.repeat(129)]])(
    'ignora header malformado: %s',
    (value) => {
      expect(resolveRequestId({ headers: { 'x-request-id': value } })).toMatch(UUID);
    },
  );
});
