import '../../config/zod-locale';
import { normalizeSocialHandle, parseSocialLinks, socialLinksInputSchema } from './social-links';

describe('normalizeSocialHandle', () => {
  it.each([
    ['instagram', 'https://www.instagram.com/teamfrost.sa/?hl=pt', 'teamfrost.sa'],
    ['instagram', '@teamfrost.sa', 'teamfrost.sa'],
    ['twitter', 'https://x.com/teamfrostSA', 'teamfrostSA'],
    ['tiktok', 'tiktok.com/@teamfrost', 'teamfrost'],
    ['twitch', 'twitch.tv/teamfrost_sa', 'teamfrost_sa'],
    ['youtube', 'https://youtube.com/@teamfrost', '@teamfrost'],
    ['youtube', 'teamfrost', 'teamfrost'],
    ['kick', ' darkwolves ', 'darkwolves'],
  ] as const)('%s: "%s" → "%s"', (network, input, expected) => {
    expect(normalizeSocialHandle(network, input)).toBe(expected);
  });
});

describe('socialLinksInputSchema', () => {
  it('guarda só os handles e remove redes vazias', () => {
    expect(
      socialLinksInputSchema.parse({
        instagram: 'https://instagram.com/kevuzin',
        twitch: '',
        kick: null,
        youtube: '@kevuzin',
      }),
    ).toEqual({ instagram: 'kevuzin', youtube: '@kevuzin' });
  });

  it('nenhuma rede preenchida vira null', () => {
    expect(socialLinksInputSchema.parse({ twitch: ' ' })).toBeNull();
  });

  it.each([
    ['twitter', 'nome_grande_demais_16', 'Usuário do Twitter/X inválido.'],
    ['twitch', 'abc', 'Usuário da Twitch inválido.'],
    ['instagram', 'com espaço', 'Usuário do Instagram inválido.'],
    ['facebook', 'abc', 'Usuário do Facebook inválido.'],
  ])('valida o formato do %s', (network, value, message) => {
    const result = socialLinksInputSchema.safeParse({ [network]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: [network], message });
  });

  it('recusa rede desconhecida', () => {
    expect(socialLinksInputSchema.safeParse({ orkut: 'kevuzin' }).success).toBe(false);
  });
});

describe('parseSocialLinks', () => {
  it('descarta jsonb fora do formato', () => {
    expect(parseSocialLinks({ instagram: 1 })).toBeNull();
    expect(parseSocialLinks({})).toBeNull();
    expect(parseSocialLinks({ kick: 'darkwolves' })).toEqual({ kick: 'darkwolves' });
  });
});
