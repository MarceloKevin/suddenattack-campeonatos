import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../../../common/pagination/pagination';
import { SOCIAL_NETWORKS, socialLinksInputSchema } from '../../../common/schemas/social-links';
import { imageUrlSchema } from '../../users/dto/user.dto';

/** Limites das telas Team.tsx / TeamManage.tsx do frontend. */
export const TEAM_TAG_MAX = 5;
export const TEAM_DESCRIPTION_MAX = 280;
export const KICK_REASON_MAX = 200;

const teamNameSchema = z.string().trim().min(2, 'Informe o nome do time.').max(40);

const teamTagSchema = z
  .string()
  .trim()
  .regex(
    new RegExp(`^[A-Za-z0-9]{2,${TEAM_TAG_MAX}}$`),
    `A TAG deve ter de 2 a ${TEAM_TAG_MAX} letras ou números.`,
  )
  .transform((tag) => tag.toUpperCase())
  .describe('Salva em maiúsculas; única entre times ativos');

const descriptionSchema = z
  .string()
  .trim()
  .max(TEAM_DESCRIPTION_MAX, `A descrição pode ter no máximo ${TEAM_DESCRIPTION_MAX} caracteres.`);

const rosterSlotSchema = z.enum(['LINEUP', 'RESERVA', 'FORA']);
const teamRoleSchema = z.enum(['CAPITAO', 'PLAYER', 'RESERVA', 'COACH']);
const userStatusSchema = z.enum(['online', 'in-game', 'offline']);

// ---------------------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------------------

export const createTeamSchema = z
  .object({
    name: teamNameSchema,
    tag: teamTagSchema,
    description: descriptionSchema.transform((value) => value || undefined).optional(),
    logoUrl: imageUrlSchema.optional().describe('publicUrl de um upload kind=team_logo'),
    bannerUrl: imageUrlSchema.optional().describe('publicUrl de um upload kind=team_banner'),
    socialLinks: socialLinksInputSchema.optional(),
  })
  .strict();

export class CreateTeamDto extends createZodDto(createTeamSchema) {}

/** Ausente = não altera; null ou "" = apaga. */
export const updateTeamSchema = z
  .object({
    name: teamNameSchema.optional(),
    tag: teamTagSchema.optional(),
    description: descriptionSchema
      .nullable()
      .transform((value) => (value === '' ? null : value))
      .optional(),
    logoUrl: imageUrlSchema.nullish(),
    bannerUrl: imageUrlSchema.nullish(),
    socialLinks: socialLinksInputSchema.nullish(),
  })
  .strict();

export class UpdateTeamDto extends createZodDto(updateTeamSchema) {}

export const searchTeamsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(40).optional().describe('Trecho do nome, da TAG ou do capitão'),
});

export class SearchTeamsQueryDto extends createZodDto(searchTeamsQuerySchema) {}

export const inviteSchema = z.object({
  nickname: z.string().trim().min(1, 'Digite o nickname do jogador.').max(40),
});

export class InviteDto extends createZodDto(inviteSchema) {}

export const removeMemberSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(KICK_REASON_MAX, `O motivo pode ter no máximo ${KICK_REASON_MAX} caracteres.`)
      .optional()
      .transform((value) => value || undefined)
      .describe('Motivo informado pelo capitão (visível só para o capitão)'),
  })
  // DELETE sem corpo também é válido.
  .default({ reason: undefined });

export class RemoveMemberDto extends createZodDto(removeMemberSchema) {}

export const updateRosterSlotSchema = z.object({ rosterSlot: rosterSlotSchema });

export class UpdateRosterSlotDto extends createZodDto(updateRosterSlotSchema) {}

export const transferCaptainSchema = z.object({
  userId: z.string().min(1).describe('Membro atual que vira capitão'),
});

export class TransferCaptainDto extends createZodDto(transferCaptainSchema) {}

// ---------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------

export const userRefSchema = z.object({
  id: z.string(),
  nickname: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});

export const teamRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  tag: z.string(),
  logoUrl: z.string().nullable(),
});

export const teamSummarySchema = teamRefSchema.extend({
  membersCount: z.number().int(),
  maxMembers: z.number().int(),
  titles: z.number().int(),
  captain: z.object({ id: z.string(), nickname: z.string() }),
});

export type TeamSummary = z.infer<typeof teamSummarySchema>;

export class TeamSummaryPageDto extends createZodDto(pageSchema(teamSummarySchema)) {}

const teamMemberSchema = z.object({
  userId: z.string(),
  nickname: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  role: teamRoleSchema,
  rosterSlot: rosterSlotSchema,
  inGameRole: z.enum(['RIFLE', 'SNA']).nullable(),
  status: userStatusSchema,
  kdRatio: z.number(),
  joinedAt: z.iso.datetime(),
});

const formerMemberSchema = z.object({
  userId: z.string(),
  nickname: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  role: teamRoleSchema,
  joinedAt: z.iso.datetime(),
  leftAt: z.iso.datetime(),
  kickReason: z.string().nullable().describe('Só aparece para o capitão'),
});

export const teamStatsSchema = z.object({
  titles: z.number().int(),
  matches: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  winRate: z.number(),
  points: z.number().int().describe('Soma dos pontos de ranking das colocações'),
});

export type TeamStats = z.infer<typeof teamStatsSchema>;

const teamHistorySchema = z.object({
  tournamentId: z.string(),
  tournamentName: z.string(),
  result: z.string().describe('CAMPEÃO, VICE-CAMPEÃO, SEMIFINAL, QUARTAS DE FINAL…'),
  placement: z.number().int(),
  points: z.number().int(),
  prize: z.string().nullable(),
  date: z.iso.datetime().describe('Fim do torneio'),
});

export const teamInviteSchema = z.object({
  id: z.string(),
  user: userRefSchema,
  invitedBy: userRefSchema,
  createdAt: z.iso.datetime(),
});

export const teamDetailSchema = teamRefSchema.extend({
  bannerUrl: z.string().nullable(),
  description: z.string().nullable(),
  socialLinks: z.partialRecord(z.enum(SOCIAL_NETWORKS), z.string()).nullable(),
  maxMembers: z.number().int(),
  createdAt: z.iso.datetime(),
  captain: z.object({ id: z.string(), nickname: z.string() }),
  members: z.array(teamMemberSchema).describe('Capitão primeiro, depois Lineup, Reserva e Fora'),
  formerMembers: z.array(formerMemberSchema),
  history: z.array(teamHistorySchema),
  stats: teamStatsSchema,
  invites: z
    .array(teamInviteSchema)
    .nullable()
    .describe('Convites pendentes; só para o capitão (null para os demais)'),
});

export type TeamDetail = z.infer<typeof teamDetailSchema>;

export class TeamDetailDto extends createZodDto(teamDetailSchema) {}

export const myInviteSchema = z.object({
  id: z.string(),
  team: teamRefSchema,
  invitedBy: userRefSchema,
  createdAt: z.iso.datetime(),
});

export type MyInvite = z.infer<typeof myInviteSchema>;

export class MyInviteListDto extends createZodDto(z.object({ items: z.array(myInviteSchema) })) {}

export class TeamInviteDto extends createZodDto(teamInviteSchema) {}

export const joinRequestSchema = z.object({
  id: z.string(),
  team: teamRefSchema,
  user: userRefSchema.extend({ inGameRole: z.enum(['RIFLE', 'SNA']).nullable() }),
  createdAt: z.iso.datetime(),
});

export type JoinRequest = z.infer<typeof joinRequestSchema>;

export class JoinRequestDto extends createZodDto(joinRequestSchema) {}

export class JoinRequestListDto extends createZodDto(
  z.object({ items: z.array(joinRequestSchema) }),
) {}

export const teamMatchSchema = z.object({
  id: z.string(),
  matchId: z.string(),
  tournamentId: z.string(),
  tournamentName: z.string(),
  opponent: z
    .object({
      entryId: z.string(),
      teamId: z.string().nullable(),
      name: z.string(),
      tag: z.string(),
      logoUrl: z.string().nullable(),
    })
    .nullable()
    .describe('null enquanto o adversário não está definido'),
  result: z.enum(['VITÓRIA', 'DERROTA', 'EMPATE']).nullable().describe('null se não concluída'),
  myScore: z.number().int(),
  opponentScore: z.number().int(),
  map: z.string().nullable(),
  format: z.enum(['MD1', 'MD3', 'MD5']),
  status: z.enum(['SCHEDULED', 'LIVE', 'COMPLETED']),
  stage: z.enum(['GROUP', 'BRACKET']),
  round: z.string().nullable().describe('Rodada da chave (QUARTAS, FINAL…)'),
  groupName: z.string().nullable(),
  date: z.iso.datetime().nullable().describe('Agendamento; null = a definir'),
});

export type TeamMatch = z.infer<typeof teamMatchSchema>;

export class TeamMatchPageDto extends createZodDto(pageSchema(teamMatchSchema)) {}
