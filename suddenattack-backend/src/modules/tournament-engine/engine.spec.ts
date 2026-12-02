import '../../config/zod-locale';
import { AppException } from '../../common/errors/app.exception';
import { EngineError } from './domain/types';
import { forceQuerySchema, matchResultSchema } from './dto/engine.dto';
import { runEngine } from './engine-errors';

describe('runEngine (EngineError → catálogo)', () => {
  it.each([
    [new EngineError('NOT_ENOUGH_TEAMS', { min: 2 }), 422, 'TOURNAMENT_NOT_ENOUGH_TEAMS'],
    [new EngineError('BRACKET_TOO_LARGE', { max: 16 }), 422, 'ENGINE_BRACKET_TOO_LARGE'],
    [
      new EngineError('GROUPS_NOT_ENOUGH_TEAMS', { min: 6, groups: 3 }),
      422,
      'ENGINE_GROUPS_NOT_ENOUGH_TEAMS',
    ],
    [new EngineError('MATCH_INVALID_SCORE', { format: 'MD5' }), 422, 'MATCH_INVALID_SCORE'],
    [new EngineError('MATCH_NOT_FOUND'), 404, 'MATCH_NOT_FOUND'],
    [new EngineError('MATCH_REOPEN_BLOCKED'), 409, 'MATCH_REOPEN_BLOCKED'],
    [new EngineError('MATCH_WINNER_MISMATCH'), 422, 'MATCH_WINNER_MISMATCH'],
  ])('%s → %i %s', (error, status, code) => {
    let thrown: unknown;
    try {
      runEngine(() => {
        throw error;
      });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(AppException);
    expect((thrown as AppException).getStatus()).toBe(status);
    expect((thrown as AppException).code).toBe(code);
  });

  it('mensagens por formato e erros que não são do engine passam direto', () => {
    expect(() =>
      runEngine(() => {
        throw new EngineError('MATCH_INVALID_SCORE', { format: 'MD1' });
      }),
    ).toThrow('Placar inválido: use números inteiros de 0 a 99.');
    expect(() =>
      runEngine(() => {
        throw new EngineError('MATCH_INVALID_SCORE', { format: 'MD5' });
      }),
    ).toThrow('Em MD5 o placar é em mapas: o vencedor fica com 3 e o perdedor com 0, 1 ou 2.');
    const boom = new Error('boom');
    expect(() =>
      runEngine(() => {
        throw boom;
      }),
    ).toThrow(boom);
    expect(runEngine(() => 42)).toBe(42);
  });
});

describe('DTOs do engine', () => {
  it('resultado: winner team1/team2 vira TEAM1/TEAM2; data ISO vira Date', () => {
    expect(
      matchResultSchema.parse({
        score1: 2,
        score2: 1,
        winner: 'team1',
        date: '2026-11-09T19:00:00-03:00',
      }),
    ).toEqual({
      score1: 2,
      score2: 1,
      winner: 'TEAM1',
      wo: false,
      date: new Date('2026-11-09T22:00:00.000Z'),
    });
    expect(matchResultSchema.parse({ score1: 0, score2: 0, winner: 'team2', wo: true })).toEqual({
      score1: 0,
      score2: 0,
      winner: 'TEAM2',
      wo: true,
      date: undefined,
    });
  });

  it('resultado: recusa placar fora de 0–99, decimal, campo desconhecido e vencedor inválido', () => {
    for (const body of [
      { score1: -1, score2: 0, winner: 'team1' },
      { score1: 100, score2: 0, winner: 'team1' },
      { score1: 1.5, score2: 0, winner: 'team1' },
      { score1: 1, score2: 0, winner: 'TEAM1' },
      { score1: 1, score2: 0, winner: 'team1', isWinner: true },
    ]) {
      expect(matchResultSchema.safeParse(body).success).toBe(false);
    }
  });

  it('force: só "true" liga', () => {
    expect(forceQuerySchema.parse({ force: 'true' })).toEqual({ force: true });
    expect(forceQuerySchema.parse({ force: 'false' })).toEqual({ force: false });
    expect(forceQuerySchema.parse({})).toEqual({ force: false });
    expect(forceQuerySchema.safeParse({ force: 'yes' }).success).toBe(false);
  });
});
