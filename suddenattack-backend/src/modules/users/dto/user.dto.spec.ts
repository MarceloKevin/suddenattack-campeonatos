import '../../../config/zod-locale';
import { updateMeSchema, updateStatsSchema } from './user.dto';

describe('updateMeSchema', () => {
  it('sanitiza a URL personalizada como o Settings.tsx', () => {
    expect(updateMeSchema.parse({ customUrl: '  Meu_Perfil!! ' }).customUrl).toBe('meu_perfil');
  });

  it('URL vazia apaga; curta demais é recusada', () => {
    expect(updateMeSchema.parse({ customUrl: '!!' }).customUrl).toBeNull();
    expect(updateMeSchema.safeParse({ customUrl: 'ab' }).error?.issues[0]?.message).toBe(
      'Use pelo menos 3 caracteres (letras, números, - ou _).',
    );
  });

  it('recusa URL personalizada com formato de ID de usuário', () => {
    expect(updateMeSchema.safeParse({ customUrl: 'cmhf0b6yk0000s8m3h2x9q1ab' }).success).toBe(
      false,
    );
  });

  it('campos ausentes ficam ausentes; "" e null apagam', () => {
    expect(updateMeSchema.parse({ knownAs: '', description: null, accountId: '' })).toEqual({
      knownAs: null,
      description: null,
      accountId: null,
    });
    expect(updateMeSchema.parse({})).toEqual({});
  });

  it('nickname em maiúsculas e redes sociais normalizadas', () => {
    expect(
      updateMeSchema.parse({
        nickname: 'viper_br',
        socialLinks: { instagram: 'https://instagram.com/viper.br', kick: '' },
      }),
    ).toEqual({ nickname: 'VIPER_BR', socialLinks: { instagram: 'viper.br' } });
  });

  it.each([
    ['descrição acima de 280', { description: 'a'.repeat(281) }, 'Use no máximo 280 caracteres.'],
    [
      'avatar em data URL',
      { avatarUrl: 'data:image/png;base64,AAAA' },
      'Informe a URL de uma imagem',
    ],
    ['função in-game inexistente', { inGameRole: 'AWP' }, undefined],
    ['campo não editável', { email: 'novo@x.com' }, undefined],
    ['tipo de conta', { userType: 'admin_master' }, undefined],
  ])('recusa %s', (_label, input, message) => {
    const result = updateMeSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (message) expect(result.error?.issues[0]?.message).toContain(message);
  });
});

describe('updateStatsSchema', () => {
  it('aceita K/D com duas casas e inteiros não negativos', () => {
    expect(updateStatsSchema.parse({ kdRatio: 1.84, headshots: 432, mvps: 18 })).toEqual({
      kdRatio: 1.84,
      headshots: 432,
      mvps: 18,
    });
  });

  it.each([[{}], [{ kdRatio: -1 }], [{ kdRatio: 1.234 }], [{ headshots: 1.5 }], [{ matches: 10 }]])(
    'recusa %o',
    (input) => {
      expect(updateStatsSchema.safeParse(input).success).toBe(false);
    },
  );
});
