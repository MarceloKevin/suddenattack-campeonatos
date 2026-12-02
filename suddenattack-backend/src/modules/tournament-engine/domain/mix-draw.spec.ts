import { seededRandom } from '../../../common/random/seeded-rng';
import { drawMixTeams } from './mix-draw';

const players = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);

describe('drawMixTeams', () => {
  it.each([
    [10, 2, 0],
    [13, 2, 3],
    [15, 3, 0],
    [24, 4, 4],
    [40, 8, 0],
    [4, 0, 4],
    [0, 0, 0],
  ])('%i aprovados → %i times de 5 e %i de fora', (n, teams, leftOut) => {
    const result = drawMixTeams(players(n), seededRandom('ab'.repeat(32)));
    expect(result.teams).toHaveLength(teams);
    expect(result.teams.every((t) => t.length === 5)).toBe(true);
    expect(result.leftOut).toHaveLength(leftOut);
    expect([...result.teams.flat(), ...result.leftOut].sort()).toEqual(players(n).sort());
  });

  it('é reproduzível com o mesmo RNG e varia com outra semente', () => {
    const a = drawMixTeams(players(23), seededRandom('01'.repeat(32)));
    expect(drawMixTeams(players(23), seededRandom('01'.repeat(32)))).toEqual(a);
    expect(drawMixTeams(players(23), seededRandom('02'.repeat(32)))).not.toEqual(a);
  });

  it('Fisher–Yates com RNG fixo: rng() = 0 rotaciona a lista', () => {
    // Com j sempre 0, cada passo troca a posição i com a primeira.
    expect(drawMixTeams(players(10), () => 0).teams).toEqual([
      ['u2', 'u3', 'u4', 'u5', 'u6'],
      ['u7', 'u8', 'u9', 'u10', 'u1'],
    ]);
  });

  it('rng() perto de 1 mantém a ordem (j = i)', () => {
    expect(drawMixTeams(players(10), () => 0.999999).teams).toEqual([
      ['u1', 'u2', 'u3', 'u4', 'u5'],
      ['u6', 'u7', 'u8', 'u9', 'u10'],
    ]);
  });

  it('não altera a lista recebida', () => {
    const input = players(12);
    const copy = [...input];
    drawMixTeams(input, seededRandom('cd'.repeat(32)));
    expect(input).toEqual(copy);
  });

  it('distribui cada jogador entre os times de forma equilibrada', () => {
    const rng = seededRandom('ef'.repeat(32));
    const firstTeamHits = new Map<string, number>();
    for (let round = 0; round < 2_000; round += 1) {
      for (const id of drawMixTeams(players(10), rng).teams[0]!) {
        firstTeamHits.set(id, (firstTeamHits.get(id) ?? 0) + 1);
      }
    }
    // Esperado: 1000 vezes no primeiro time para cada um dos 10 jogadores.
    for (const hits of firstTeamHits.values()) {
      expect(hits).toBeGreaterThan(880);
      expect(hits).toBeLessThan(1_120);
    }
  });
});
