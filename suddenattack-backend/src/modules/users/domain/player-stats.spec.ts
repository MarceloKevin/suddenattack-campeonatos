import { sanitizeCustomUrl, looksLikeUserId } from './custom-url';
import { titlesByStructure, winRate } from './player-stats';

describe('winRate', () => {
  it.each([
    [0, 0, 0],
    [2, 3, 66.7],
    [28, 42, 66.7],
    [1, 1, 100],
    [0, 5, 0],
  ])('%i vitórias em %i partidas = %d%%', (wins, matches, expected) => {
    expect(winRate(wins, matches)).toBe(expected);
  });
});

describe('titlesByStructure', () => {
  it('conta títulos por estrutura e inclui as que não têm título', () => {
    const titles = titlesByStructure(['single_elim', 'mix_single_elim', 'single_elim']);

    expect(titles).toHaveLength(5);
    expect(titles.find((t) => t.structure === 'single_elim')).toEqual({
      structure: 'single_elim',
      label: 'Mata-mata — eliminação única',
      count: 2,
    });
    expect(titles.find((t) => t.structure === 'mix_single_elim')?.count).toBe(1);
    expect(titles.find((t) => t.structure === 'double_elim')?.count).toBe(0);
  });
});

describe('customUrl', () => {
  it.each([
    ['Meu_Perfil!!', 'meu_perfil'],
    ['  kevuzin-sa  ', 'kevuzin-sa'],
    ['ÇÃO123', 'o123'],
    ['a'.repeat(40), 'a'.repeat(32)],
  ])('sanitiza "%s" como o frontend', (input, expected) => {
    expect(sanitizeCustomUrl(input)).toBe(expected);
  });

  it('detecta valores com formato de ID', () => {
    expect(looksLikeUserId('cmhf0b6yk0000s8m3h2x9q1ab')).toBe(true);
    expect(looksLikeUserId('kevuzin')).toBe(false);
  });
});
