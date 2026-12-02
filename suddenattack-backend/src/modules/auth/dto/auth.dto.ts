import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { accountIdSchema, meSchema, nameSchema, nicknameSchema } from '../../users/dto/user.dto';

export { meSchema, type Me, MeDto } from '../../users/dto/user.dto';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ error: 'Informe um e-mail válido.' }));

// Campos e regras da tela de cadastro do frontend (Register.tsx).
export const registerSchema = z.object({
  name: nameSchema,
  nickname: nicknameSchema,
  email: emailSchema,
  password: z
    .string()
    .min(6, 'A senha deve ter no mínimo 6 caracteres.')
    .max(128, 'A senha deve ter no máximo 128 caracteres.'),
  knownAs: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((value) => value || undefined)
    .describe('Como o jogador é conhecido no Sudden'),
  accountId: accountIdSchema.optional(),
});

export class RegisterDto extends createZodDto(registerSchema) {}

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Informe a senha.').max(128),
});

export class LoginDto extends createZodDto(loginSchema) {}

export const accessTokenSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().describe('Validade do access token, em segundos'),
});

export class AccessTokenDto extends createZodDto(accessTokenSchema) {}

export const authResponseSchema = accessTokenSchema.extend({ user: meSchema });

export class AuthResponseDto extends createZodDto(authResponseSchema) {}
