import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { USER_TYPES } from '../../../common/auth/user-type';
import { pageSchema, paginationQuerySchema } from '../../../common/pagination/pagination';
import { SOCIAL_NETWORKS, socialLinksInputSchema } from '../../../common/schemas/social-links';
import { CUSTOM_URL_MIN_LENGTH, looksLikeUserId, sanitizeCustomUrl } from '../domain/custom-url';
import { TOURNAMENT_STRUCTURES } from '../domain/player-stats';

// ---------------------------------------------------------------------------------------
// Campos reutilizados (cadastro e edição de perfil)
// ---------------------------------------------------------------------------------------

export const nameSchema = z.string().trim().min(2, 'Informe seu nome completo.').max(80);

export const nicknameSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9_.-]{3,20}$/,
    'O nickname deve ter de 3 a 20 caracteres: letras, números, "_", "." ou "-".',
  )
  .transform((value) => value.toUpperCase())
  .describe('Salvo em maiúsculas');

export const accountIdSchema = z
  .string()
  .trim()
  .regex(/^\d{1,20}$/, 'O ID da conta deve ter apenas números (até 20 dígitos).')
  .describe('ID da conta no jogo');

export const DESCRIPTION_MAX = 280;

/** Texto opcional: ausente = não altera; "" ou null = apaga. */
const clearableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres.`)
    .nullable()
    .transform((value) => (value === '' ? null : value))
    .optional();

/** URL de imagem; o service confere se é upload próprio (UploadsService.assertUsableUpload). */
export const imageUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/, error: 'Informe a URL de uma imagem (http ou https).' }));

const customUrlSchema = z
  .string()
  .max(200)
  .transform(sanitizeCustomUrl)
  .refine((slug) => slug === '' || slug.length >= CUSTOM_URL_MIN_LENGTH, {
    message: 'Use pelo menos 3 caracteres (letras, números, - ou _).',
  })
  .refine((slug) => !looksLikeUserId(slug), {
    message: 'Essa URL personalizada não está disponível.',
  })
  .transform((slug) => slug || null)
  .describe('Sanitizada: minúsculas, só letras, números, - e _, até 32 caracteres');

// ---------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------

const userStatusSchema = z.enum(['online', 'in-game', 'offline']);
const inGameRoleSchema = z.enum(['RIFLE', 'SNA']);
const publicSocialLinksSchema = z.partialRecord(z.enum(SOCIAL_NETWORKS), z.string()).nullable();

export const currentTeamSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    tag: z.string(),
    logoUrl: z.string().nullable(),
    role: z.enum(['CAPITAO', 'PLAYER', 'RESERVA', 'COACH']),
    rosterSlot: z.enum(['LINEUP', 'RESERVA', 'FORA']),
    isCaptain: z.boolean(),
  })
  .nullable()
  .describe('Time atual (membership ativa) ou null');

export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  nickname: z.string(),
  knownAs: z.string().nullable(),
  accountId: z.string().nullable(),
  customUrl: z.string().nullable(),
  description: z.string().nullable(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
  socialLinks: publicSocialLinksSchema,
  inGameRole: inGameRoleSchema.nullable(),
  userType: z.enum(USER_TYPES),
  isAdmin: z.boolean().describe('Derivado de userType (admin ou superior)'),
  accountActive: z.boolean(),
  status: userStatusSchema,
  createdAt: z.iso.datetime(),
  team: currentTeamSchema,
});

export type Me = z.infer<typeof meSchema>;

export class MeDto extends createZodDto(meSchema) {}

export const userStatsSchema = z.object({
  matches: z.number().int().describe('Partidas concluídas em que o jogador estava escalado'),
  wins: z.number().int(),
  losses: z.number().int(),
  winRate: z.number().describe('Percentual, uma casa decimal'),
  kdRatio: z.number().describe('Editado por admin'),
  headshots: z.number().int().describe('Editado por admin'),
  mvps: z.number().int().describe('Editado por admin'),
});

export type UserStats = z.infer<typeof userStatsSchema>;

export class UserStatsDto extends createZodDto(userStatsSchema) {}

const structureSchema = z.enum(TOURNAMENT_STRUCTURES as [string, ...string[]]);

export const recentMatchSchema = z.object({
  id: z.string(),
  matchId: z.string(),
  tournamentId: z.string(),
  tournamentName: z.string(),
  opponent: z.object({
    entryId: z.string(),
    teamId: z.string().nullable().describe('null em times sorteados do MIX'),
    name: z.string(),
    tag: z.string(),
    logoUrl: z.string().nullable(),
  }),
  result: z.enum(['VITÓRIA', 'DERROTA', 'EMPATE']),
  myScore: z.number().int(),
  opponentScore: z.number().int(),
  map: z.string().nullable().describe('Mapas jogados, separados por " · "'),
  format: z.enum(['MD1', 'MD3', 'MD5']),
  date: z.iso.datetime(),
  duration: z.null().describe('Sem fonte de dados ainda'),
});

export type RecentMatch = z.infer<typeof recentMatchSchema>;

export class RecentMatchPageDto extends createZodDto(pageSchema(recentMatchSchema)) {}

export const publicProfileSchema = meSchema.omit({ email: true, accountActive: true }).extend({
  stats: userStatsSchema,
  titlesByFormat: z
    .array(z.object({ structure: structureSchema, label: z.string(), count: z.number().int() }))
    .describe('Títulos (1º lugar) por estrutura de torneio'),
  achievements: z
    .array(
      z.object({
        tournamentId: z.string(),
        tournamentName: z.string(),
        structure: structureSchema,
        placement: z.number().int(),
        points: z.number().int(),
        date: z.iso.datetime().describe('Fim do torneio'),
      }),
    )
    .describe('Últimas colocações em torneios (até 4)'),
  recentMatches: z.array(recentMatchSchema).describe('Últimas 5 partidas'),
});

export type PublicProfile = z.infer<typeof publicProfileSchema>;

export class PublicProfileDto extends createZodDto(publicProfileSchema) {}

export const userSummarySchema = z.object({
  id: z.string(),
  nickname: z.string(),
  name: z.string(),
  knownAs: z.string().nullable(),
  customUrl: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  inGameRole: inGameRoleSchema.nullable(),
  status: userStatusSchema,
  team: z
    .object({ id: z.string(), name: z.string(), tag: z.string(), logoUrl: z.string().nullable() })
    .nullable(),
});

export type UserSummary = z.infer<typeof userSummarySchema>;

export class UserSummaryPageDto extends createZodDto(pageSchema(userSummarySchema)) {}

// ---------------------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------------------

export const searchUsersQuerySchema = paginationQuerySchema.extend({
  search: z
    .string()
    .trim()
    .max(40)
    .optional()
    .describe('Trecho do nickname ou de "conhecido como"'),
});

export class SearchUsersQueryDto extends createZodDto(searchUsersQuerySchema) {}

export class PaginationQueryDto extends createZodDto(paginationQuerySchema) {}

/** Campos da tela de configurações (Settings.tsx). Ausente = não altera; null/"" = apaga. */
export const updateMeSchema = z
  .object({
    name: nameSchema.optional(),
    nickname: nicknameSchema.optional(),
    knownAs: clearableText(80),
    accountId: z
      .union([accountIdSchema, z.literal('')])
      .nullable()
      .transform((value) => (value === '' ? null : value))
      .optional(),
    customUrl: customUrlSchema.nullish(),
    description: clearableText(DESCRIPTION_MAX),
    socialLinks: socialLinksInputSchema
      .nullish()
      .describe(
        'Handle ou URL do perfil por rede; só o handle é guardado. Substitui o conjunto todo',
      ),
    inGameRole: inGameRoleSchema.nullish(),
    avatarUrl: imageUrlSchema.nullish(),
    bannerUrl: imageUrlSchema.nullish(),
  })
  .strict();

export class UpdateMeDto extends createZodDto(updateMeSchema) {}

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual.').max(128),
  newPassword: z
    .string()
    .min(6, 'A senha deve ter no mínimo 6 caracteres.')
    .max(128, 'A senha deve ter no máximo 128 caracteres.'),
});

export class ChangePasswordDto extends createZodDto(changePasswordSchema) {}

export const updateStatsSchema = z
  .object({
    kdRatio: z.number().min(0).max(999.99).multipleOf(0.01).optional(),
    headshots: z.number().int().min(0).max(1_000_000_000).optional(),
    mvps: z.number().int().min(0).max(1_000_000_000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Informe ao menos um campo (kdRatio, headshots ou mvps).',
  });

export class UpdateStatsDto extends createZodDto(updateStatsSchema) {}
