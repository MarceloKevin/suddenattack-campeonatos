import '../../../config/zod-locale';
import { loginSchema, registerSchema } from './auth.dto';

const valid = {
  name: '  Gabriel Santos ',
  nickname: 'viper_br',
  email: '  Viper@Exemplo.COM ',
  password: 'senha123',
};

describe('registerSchema', () => {
  it('normaliza nickname (maiúsculas), e-mail (minúsculas) e espaços', () => {
    expect(registerSchema.parse(valid)).toEqual({
      name: 'Gabriel Santos',
      nickname: 'VIPER_BR',
      email: 'viper@exemplo.com',
      password: 'senha123',
    });
  });

  it('campos opcionais vazios viram ausentes', () => {
    expect(registerSchema.parse({ ...valid, knownAs: '  ' }).knownAs).toBeUndefined();
  });

  it.each([
    ['nickname curto', { nickname: 'ab' }, 'O nickname deve ter de 3 a 20 caracteres'],
    ['nickname com espaço', { nickname: 'VIPER BR' }, 'O nickname deve ter de 3 a 20 caracteres'],
    ['e-mail inválido', { email: 'viper@' }, 'Informe um e-mail válido.'],
    ['senha curta', { password: '12345' }, 'A senha deve ter no mínimo 6 caracteres.'],
    ['ID da conta com letras', { accountId: '12a' }, 'apenas números'],
    ['ID da conta com 21 dígitos', { accountId: '1'.repeat(21) }, 'apenas números'],
    ['nome vazio', { name: ' ' }, 'Informe seu nome completo.'],
  ])('recusa %s', (_label, override, message) => {
    const result = registerSchema.safeParse({ ...valid, ...override });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain(message);
  });
});

describe('loginSchema', () => {
  it('normaliza o e-mail e não impõe tamanho mínimo à senha', () => {
    expect(loginSchema.parse({ email: ' A@B.com', password: 'x' })).toEqual({
      email: 'a@b.com',
      password: 'x',
    });
  });

  it('exige senha', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
  });
});
