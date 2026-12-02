import { AppException } from '../../../common/errors/app.exception';
import { assertEntryRoster, entryRosterViolation } from './entry-roster';

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('entryRosterViolation', () => {
  it.each([
    [ids('l', 5), [], null],
    [ids('l', 5), ids('r', 1), null],
    [ids('l', 5), ids('r', 2), null],
    [ids('l', 4), [], 'lineup_size'],
    [ids('l', 6), [], 'lineup_size'],
    [[], [], 'lineup_size'],
    [ids('l', 5), ids('r', 3), 'reserves_limit'],
    [['a', 'a', 'b', 'c', 'd'], [], 'duplicate_player'],
    [ids('l', 5), ['l0'], 'duplicate_player'],
    [ids('l', 5), ['r', 'r'], 'duplicate_player'],
  ])('lineup %j + reservas %j → %s', (lineup, reserves, expected) => {
    expect(entryRosterViolation(lineup, reserves)).toBe(expected);
  });

  it('tamanho da lineup é checado antes das reservas e da repetição', () => {
    expect(entryRosterViolation(['a', 'a'], ids('r', 3))).toBe('lineup_size');
  });

  it.each([
    [
      ids('l', 4),
      [],
      'REGISTRATION_LINEUP_SIZE',
      'Selecione exatamente 5 jogadores para a Lineup.',
    ],
    [
      ids('l', 5),
      ids('r', 3),
      'REGISTRATION_RESERVES_LIMIT',
      'Selecione no máximo 2 jogadores reservas.',
    ],
    [
      ids('l', 5),
      ['l1'],
      'REGISTRATION_DUPLICATE_PLAYER',
      'Um jogador não pode estar em Lineup e Reserva ao mesmo tempo.',
    ],
  ])('assertEntryRoster lança %s', (lineup, reserves, code, message) => {
    let error: unknown;
    try {
      assertEntryRoster(lineup, reserves);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code, message });
  });
});
