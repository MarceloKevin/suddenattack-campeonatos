import { seededRandom } from './seeded-rng';

const SEED_A = 'a'.repeat(64);
const SEED_B = '0123456789abcdef'.repeat(4);

const take = (rng: () => number, n: number) => Array.from({ length: n }, () => rng());

describe('seededRandom', () => {
  it('a mesma semente reproduz a mesma sequência', () => {
    expect(take(seededRandom(SEED_A), 50)).toEqual(take(seededRandom(SEED_A), 50));
  });

  it('sementes diferentes geram sequências diferentes', () => {
    expect(take(seededRandom(SEED_A), 10)).not.toEqual(take(seededRandom(SEED_B), 10));
  });

  it('gera valores em [0, 1) com distribuição aproximadamente uniforme', () => {
    const values = take(seededRandom(SEED_B), 20_000);
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(mean).toBeGreaterThan(0.48);
    expect(mean).toBeLessThan(0.52);
    const buckets = Array.from({ length: 10 }, () => 0);
    for (const v of values) buckets[Math.floor(v * 10)]! += 1;
    for (const count of buckets) expect(count).toBeGreaterThan(1_700);
  });

  it('atravessa vários blocos SHA-256 sem repetir valores', () => {
    const values = take(seededRandom(SEED_A), 1_000);
    expect(new Set(values).size).toBe(values.length);
  });

  it('recusa semente curta ou fora de hexadecimal', () => {
    expect(() => seededRandom('abc')).toThrow();
    expect(() => seededRandom('z'.repeat(64))).toThrow();
  });
});
