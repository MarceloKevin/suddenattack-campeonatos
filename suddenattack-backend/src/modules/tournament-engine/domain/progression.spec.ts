import { generateGroupMatches } from './groups';
import { generateKnockoutBracket } from './knockout';
import { applyMatchResult, reopenMatch } from './progression';
import { normalizeScore } from './score';
import {
  byId,
  byRound,
  expectEngineError,
  FORMATS,
  NOW,
  playAll,
  teams,
  winningScore,
} from './test-helpers';
import type { EngineErrorCode, EngineMatch, MatchFormat } from './types';

const single = (n: number) =>
  generateKnockoutBracket(teams(n), { structure: 'single_elim', formats: FORMATS });
const double = (n: number) =>
  generateKnockoutBracket(teams(n), { structure: 'double_elim', formats: FORMATS });

const play = (matches: EngineMatch[], id: string, winner: 'TEAM1' | 'TEAM2' = 'TEAM1') =>
  applyMatchResult(matches, id, winningScore(byId(matches, id), winner), NOW).matches;

describe('normalizeScore (placar × formato)', () => {
  it.each<[MatchFormat, number, number, 'TEAM1' | 'TEAM2']>([
    ['MD1', 13, 7, 'TEAM1'],
    ['MD1', 1, 0, 'TEAM1'],
    ['MD1', 16, 14, 'TEAM1'],
    ['MD1', 5, 13, 'TEAM2'],
    ['MD3', 2, 0, 'TEAM1'],
    ['MD3', 2, 1, 'TEAM1'],
    ['MD3', 1, 2, 'TEAM2'],
    ['MD5', 3, 0, 'TEAM1'],
    ['MD5', 3, 2, 'TEAM1'],
    ['MD5', 2, 3, 'TEAM2'],
  ])('%s %i × %i vencedor %s é válido', (format, score1, score2, winner) => {
    expect(normalizeScore(format, { score1, score2, winner })).toEqual({
      team1Score: score1,
      team2Score: score2,
    });
  });

  it.each<[MatchFormat, number, number, 'TEAM1' | 'TEAM2', EngineErrorCode]>([
    ['MD1', 7, 7, 'TEAM1', 'MATCH_DRAW_NOT_ALLOWED'],
    ['MD3', 1, 1, 'TEAM2', 'MATCH_DRAW_NOT_ALLOWED'],
    ['MD1', 7, 13, 'TEAM1', 'MATCH_WINNER_MISMATCH'],
    ['MD3', 0, 2, 'TEAM1', 'MATCH_WINNER_MISMATCH'],
    ['MD3', 1, 0, 'TEAM1', 'MATCH_INVALID_SCORE'],
    ['MD3', 3, 0, 'TEAM1', 'MATCH_INVALID_SCORE'],
    ['MD3', 13, 7, 'TEAM1', 'MATCH_INVALID_SCORE'],
    ['MD5', 2, 1, 'TEAM1', 'MATCH_INVALID_SCORE'],
    ['MD5', 4, 1, 'TEAM1', 'MATCH_INVALID_SCORE'],
    ['MD1', -1, 3, 'TEAM2', 'MATCH_INVALID_SCORE'],
    ['MD1', 1.5, 0, 'TEAM1', 'MATCH_INVALID_SCORE'],
    ['MD1', 100, 0, 'TEAM1', 'MATCH_INVALID_SCORE'],
  ])('%s %i × %i vencedor %s → %s', (format, score1, score2, winner, code) => {
    expectEngineError(() => normalizeScore(format, { score1, score2, winner }), code);
  });

  it('W.O.: vencedor com max(placar, 1), perdedor 0, mesmo empatado ou fora do formato', () => {
    expect(normalizeScore('MD3', { score1: 0, score2: 0, winner: 'TEAM1', wo: true })).toEqual({
      team1Score: 1,
      team2Score: 0,
    });
    expect(normalizeScore('MD5', { score1: 4, score2: 2, winner: 'TEAM2', wo: true })).toEqual({
      team1Score: 0,
      team2Score: 2,
    });
    expect(normalizeScore('MD1', { score1: 13, score2: 0, winner: 'TEAM1', wo: true })).toEqual({
      team1Score: 13,
      team2Score: 0,
    });
  });
});

describe('applyMatchResult', () => {
  it('encerra a partida e leva o vencedor para a próxima vaga', () => {
    const start = single(4);
    const [sf1, sf2] = byRound(start, 'SEMIFINAL');
    const date = new Date('2026-11-09T22:00:00.000Z');
    const result = applyMatchResult(
      start,
      sf2!.id,
      { score1: 1, score2: 2, winner: 'TEAM2', date },
      NOW,
    );
    expect(byId(result.matches, sf2!.id)).toMatchObject({
      status: 'COMPLETED',
      winner: sf2!.team2,
      team1Score: 1,
      team2Score: 2,
      wo: false,
      scheduledAt: date,
      completedAt: NOW,
    });
    expect(byRound(result.matches, 'FINAL')[0]).toMatchObject({ team1: null, team2: sf2!.team2 });
    expect(result.champion).toBeNull();
    // Entrada não é alterada.
    expect(byId(start, sf2!.id).status).toBe('SCHEDULED');
    expect(byId(start, sf1!.id).status).toBe('SCHEDULED');
  });

  it('W.O. encerra com o placar do protótipo e avança', () => {
    const start = single(2);
    const final = start[0]!;
    const result = applyMatchResult(
      start,
      final.id,
      { score1: 0, score2: 0, winner: 'TEAM2', wo: true },
      NOW,
    );
    expect(result.matches[0]).toMatchObject({ wo: true, team1Score: 0, team2Score: 1 });
    expect(result.champion).toBe('t2');
  });

  it('dupla eliminação: perdedor da superior cai na vaga definida da inferior', () => {
    const start = double(4);
    const [sf1] = byRound(start, 'SEMIFINAL');
    const after = play(start, sf1!.id, 'TEAM2');
    const lb1 = byRound(after, 'LB_R1')[0]!;
    expect(lb1.team1).toBe(sf1!.team1);
    expect(byRound(after, 'FINAL')[0]!.team1).toBe(sf1!.team2);
  });

  it('erros: partida inexistente, BYE, lados indefinidos, placar inválido', () => {
    const start = single(3);
    const [bye, real] = byRound(start, 'SEMIFINAL');
    const final = byRound(start, 'FINAL')[0]!;
    const ok = { score1: 2, score2: 0, winner: 'TEAM1' as const };
    expectEngineError(() => applyMatchResult(start, 'nope', ok, NOW), 'MATCH_NOT_FOUND');
    expectEngineError(() => applyMatchResult(start, bye!.id, ok, NOW), 'MATCH_IS_BYE');
    expectEngineError(() => applyMatchResult(start, final.id, ok, NOW), 'MATCH_TEAMS_UNDEFINED');
    expectEngineError(
      () => applyMatchResult(start, real!.id, { ...ok, score2: 2 }, NOW),
      'MATCH_DRAW_NOT_ALLOWED',
    );
    expectEngineError(
      () => applyMatchResult(start, real!.id, { ...ok, score1: 1 }, NOW),
      'MATCH_INVALID_SCORE',
    );
  });

  it('corrigir resultado troca o time na partida seguinte ainda não jogada', () => {
    const start = single(4);
    const [sf1] = byRound(start, 'SEMIFINAL');
    const once = play(start, sf1!.id, 'TEAM1');
    const fixed = play(once, sf1!.id, 'TEAM2');
    expect(byId(fixed, sf1!.id).winner).toBe(sf1!.team2);
    expect(byRound(fixed, 'FINAL')[0]!.team1).toBe(sf1!.team2);
  });

  it('não corrige se a partida seguinte já foi jogada ou está ao vivo', () => {
    const start = single(4);
    const [sf1, sf2] = byRound(start, 'SEMIFINAL');
    let m = play(play(start, sf1!.id), sf2!.id);
    const final = byRound(m, 'FINAL')[0]!;

    const live = m.map((x) => (x.id === final.id ? { ...x, status: 'LIVE' as const } : x));
    expectEngineError(() => play(live, sf1!.id, 'TEAM2'), 'MATCH_REOPEN_BLOCKED');

    m = play(m, final.id);
    expectEngineError(() => play(m, sf1!.id, 'TEAM2'), 'MATCH_REOPEN_BLOCKED');
    // A própria final pode ser corrigida: o campeão muda.
    const fixed = applyMatchResult(m, final.id, winningScore(final, 'TEAM2'), NOW);
    expect(fixed.champion).toBe(byId(m, final.id).team2);
  });

  it('partidas de grupo: sem avanço e sem empate', () => {
    const [match] = generateGroupMatches(
      [{ id: 'g', name: 'GRUPO A', order: 0, entryIds: ['a', 'b'] }],
      'MD1',
    );
    const result = applyMatchResult(
      [match!],
      match!.id,
      { score1: 13, score2: 9, winner: 'TEAM1' },
      NOW,
    );
    expect(result.matches[0]).toMatchObject({ status: 'COMPLETED', winner: 'a' });
    expect(result.champion).toBeNull();
    expectEngineError(
      () => applyMatchResult([match!], match!.id, { score1: 9, score2: 9, winner: 'TEAM1' }, NOW),
      'MATCH_DRAW_NOT_ALLOWED',
    );
  });
});

describe('reopenMatch', () => {
  it('desfaz o resultado e tira o vencedor da próxima partida', () => {
    const start = single(4);
    const [sf1] = byRound(start, 'SEMIFINAL');
    const played = play(start, sf1!.id);
    const { matches, champion } = reopenMatch(played, sf1!.id);
    expect(byId(matches, sf1!.id)).toMatchObject({
      status: 'SCHEDULED',
      winner: null,
      team1Score: 0,
      team2Score: 0,
      wo: false,
      completedAt: null,
    });
    expect(byRound(matches, 'FINAL')[0]!.team1).toBeNull();
    expect(champion).toBeNull();
  });

  it('reabrir a decisiva tira o campeão', () => {
    const { matches } = playAll(double(4));
    const gf = byRound(matches, 'GRAND_FINAL')[0]!;
    expect(reopenMatch(matches, gf.id).champion).toBeNull();
  });

  it('desfaz em cascata o BYE automático que dependia do time', () => {
    const start = double(3);
    const real = byRound(start, 'SEMIFINAL')[1]!;
    const played = play(start, real.id);
    const lb1 = byRound(played, 'LB_R1')[0]!;
    expect(lb1).toMatchObject({ isBye: true, status: 'COMPLETED' });
    expect(byRound(played, 'LB_FINAL')[0]!.team1).toBe(real.team2);

    const { matches } = reopenMatch(played, real.id);
    expect(byId(matches, lb1.id)).toMatchObject({
      status: 'SCHEDULED',
      isBye: false,
      winner: null,
      team1: null,
      team2: null,
    });
    expect(byRound(matches, 'LB_FINAL')[0]!.team1).toBeNull();
    expect(byRound(matches, 'FINAL')[0]!.team2).toBeNull();
    // Jogar de novo refaz o BYE.
    const again = play(matches, real.id, 'TEAM2');
    expect(byId(again, lb1.id)).toMatchObject({ isBye: true, winner: real.team1 });
  });

  it('erros: partida sem resultado, BYE, inexistente', () => {
    const start = single(3);
    const [bye, real] = byRound(start, 'SEMIFINAL');
    expectEngineError(() => reopenMatch(start, real!.id), 'MATCH_NOT_COMPLETED');
    expectEngineError(() => reopenMatch(start, bye!.id), 'MATCH_IS_BYE');
    expectEngineError(() => reopenMatch(start, 'x'), 'MATCH_NOT_FOUND');
  });

  it('bloqueado se o perdedor já jogou na chave inferior', () => {
    const start = double(4);
    const [sf1, sf2] = byRound(start, 'SEMIFINAL');
    let m = play(play(start, sf1!.id), sf2!.id);
    m = play(m, byRound(m, 'LB_R1')[0]!.id);
    expectEngineError(() => reopenMatch(m, sf1!.id), 'MATCH_REOPEN_BLOCKED');
  });
});
