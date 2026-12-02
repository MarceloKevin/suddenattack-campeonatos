import { normalizeMapName } from './map-name';

describe('normalizeMapName', () => {
  it.each([
    ['Crossport', 'crossport'],
    ['Old town', 'oldtown'],
    ['Old_Town', 'oldtown'],
    ['dragon-road', 'dragonroad'],
    ['  Third  Supply Base ', 'thirdsupplybase'],
    ['Depot5', 'depot5'],
  ])('"%s" → "%s"', (name, key) => {
    expect(normalizeMapName(name)).toBe(key);
  });

  it('nomes que diferem só em espaço, "_", "-" ou maiúsculas colidem', () => {
    expect(normalizeMapName('City Cat')).toBe(normalizeMapName('city_cat'));
    expect(normalizeMapName('CITY-CAT')).toBe(normalizeMapName('CityCat'));
  });
});
