import type { UserType } from '../../generated/prisma/client';
import { hasMinUserType, isAdminUserType, USER_TYPES } from './user-type';

// Ordem do mais forte para o mais fraco; a tabela é derivada dela para cobrir as 25 combinações.
const HIERARCHY: UserType[] = ['admin_master', 'admin_full', 'admin', 'streamer', 'player'];

describe('hierarquia de tipos de conta', () => {
  const combinations = HIERARCHY.flatMap((actual, actualIndex) =>
    HIERARCHY.map((required, requiredIndex) => [actual, required, actualIndex <= requiredIndex]),
  ) as [UserType, UserType, boolean][];

  it.each(combinations)('%s atende mínimo %s? %s', (actual, required, expected) => {
    expect(hasMinUserType(actual, required)).toBe(expected);
  });

  it('lista todos os tipos', () => {
    expect([...USER_TYPES].sort()).toEqual([...HIERARCHY].sort());
  });

  it.each([
    ['admin_master', true],
    ['admin_full', true],
    ['admin', true],
    ['streamer', false],
    ['player', false],
  ] as [UserType, boolean][])('isAdminUserType(%s) = %s', (type, expected) => {
    expect(isAdminUserType(type)).toBe(expected);
  });
});
