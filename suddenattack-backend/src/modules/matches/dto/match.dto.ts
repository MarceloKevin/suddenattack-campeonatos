import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { paginationQuerySchema, pageSchema } from '../../../common/pagination/pagination';
import { userRefSchema } from '../../teams/dto/team.dto';
import { imageUrlSchema } from '../../users/dto/user.dto';
import { MAP_SCORE_MAX } from '../domain/series';

export const EVIDENCE_COMMENT_MAX = 500;
export const CHAT_TEXT_MAX = 500;

const slotSchema = z.enum(['TEAM1', 'TEAM2']);

// ---------------------------------------------------------------------------------------
// Requisições
// ---------------------------------------------------------------------------------------

export class ScheduleMatchDto extends createZodDto(
  z
    .object({
      scheduledAt: z.iso.datetime({ offset: true }).nullable().describe('null = a definir'),
      streamUrl: z
        .url({ protocol: /^https?$/, error: 'Informe um link http(s) válido para a transmissão.' })
        .max(300)
        .nullable(),
      server: z.string().trim().max(80).nullable(),
    })
    .strict(),
) {}

export class VetoActionDto extends createZodDto(
  z
    .object({
      mapId: z.string().min(1),
      action: z.enum(['ban', 'pick']),
    })
    .strict(),
) {}

const mapScoreSchema = z
  .number()
  .int('O placar precisa ser um número inteiro.')
  .min(0, 'O placar não pode ser negativo.')
  .max(MAP_SCORE_MAX, `O placar vai até ${MAP_SCORE_MAX}.`);

export class MapScoreDto extends createZodDto(
  z
    .object({
      team1Score: mapScoreSchema.describe('Rounds do time 1 no mapa'),
      team2Score: mapScoreSchema,
    })
    .strict(),
) {}

export class MapNumberParamDto extends createZodDto(
  z.object({
    id: z.string(),
    matchId: z.string(),
    number: z.coerce.number().int().min(1).max(5).describe('1º mapa, 2º mapa… (ordem dos picks)'),
  }),
) {}

export class AddEvidenceDto extends createZodDto(
  z
    .object({
      imageUrl: imageUrlSchema.describe('publicUrl de upload kind=match_evidence'),
      comment: z
        .string()
        .trim()
        .max(
          EVIDENCE_COMMENT_MAX,
          `O comentário pode ter no máximo ${EVIDENCE_COMMENT_MAX} caracteres.`,
        )
        .default(''),
    })
    .strict(),
) {}

export class ChatMessageDto extends createZodDto(
  z
    .object({
      text: z
        .string()
        .trim()
        .min(1, 'Digite uma mensagem.')
        .max(CHAT_TEXT_MAX, `A mensagem pode ter no máximo ${CHAT_TEXT_MAX} caracteres.`),
    })
    .strict(),
) {}

export class ChatQueryDto extends createZodDto(paginationQuerySchema) {}

// ---------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------

const mapRefSchema = z.object({ id: z.string(), name: z.string(), imageUrl: z.string() });

const playerSchema = userRefSchema.extend({
  inGameRole: z.enum(['RIFLE', 'SNA']).nullable(),
  isCaptain: z.boolean(),
});

const sideSchema = z.object({
  entryId: z.string(),
  teamId: z.string().nullable(),
  name: z.string(),
  tag: z.string(),
  logoUrl: z.string().nullable(),
  isMixTeam: z.boolean(),
  lineup: z.array(playerSchema).describe('Escalação do torneio (no MIX: os sorteados)'),
  reserves: z.array(playerSchema),
});

export const matchDetailSchema = z.object({
  id: z.string(),
  tournament: z.object({
    id: z.string(),
    name: z.string(),
    tag: z.string(),
    bannerUrl: z.string().nullable(),
    status: z.enum(['draft', 'open', 'active', 'finished']),
  }),
  matchNumber: z.number().int(),
  stage: z.enum(['GROUP', 'BRACKET']),
  round: z.string().nullable(),
  bracketSide: z.enum(['winners', 'losers', 'grand']).nullable(),
  group: z.object({ id: z.string(), name: z.string() }).nullable(),
  status: z.enum(['SCHEDULED', 'LIVE', 'COMPLETED']),
  format: z.enum(['MD1', 'MD3', 'MD5']),
  wo: z.boolean(),
  isBye: z.boolean(),
  scheduledAt: z.iso.datetime().nullable().describe('null = a definir'),
  startedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  streamUrl: z.string().nullable(),
  server: z.string().nullable(),
  team1: sideSchema.nullable().describe('null = a definir'),
  team2: sideSchema.nullable(),
  team1Score: z.number().int().describe('Placar da série (rounds na MD1, mapas na MD3/MD5)'),
  team2Score: z.number().int(),
  winnerEntryId: z.string().nullable(),
  veto: z.object({
    enabled: z
      .boolean()
      .describe('false = pool do torneio menor que a série ou partida sem confronto'),
    complete: z.boolean(),
    turn: z
      .object({ step: z.number().int(), action: z.enum(['ban', 'pick']), side: slotSchema })
      .nullable(),
    maps: z.array(
      z.object({
        map: mapRefSchema,
        status: z.enum(['AVAILABLE', 'BANNED_TEAM1', 'BANNED_TEAM2', 'PICKED', 'NOT_PLAYED']),
        pickedBy: slotSchema.nullable().describe('null em pick = mapa decisivo'),
        order: z.number().int().nullable().describe('Posição na sequência do veto'),
      }),
    ),
  }),
  playedMaps: z.array(
    z.object({
      number: z.number().int(),
      map: mapRefSchema,
      status: z.enum(['PICKED', 'NOT_PLAYED']),
      pickedBy: slotSchema.nullable(),
      team1Score: z.number().int().nullable(),
      team2Score: z.number().int().nullable(),
    }),
  ),
  evidence: z.array(
    z.object({
      id: z.string(),
      imageUrl: z.string(),
      comment: z.string(),
      uploadedBy: userRefSchema,
      createdAt: z.iso.datetime(),
    }),
  ),
  adminCall: z.object({
    status: z.enum(['none', 'pending', 'resolved']),
    calledAt: z.iso.datetime().nullable(),
    calledBy: userRefSchema.nullable(),
    resolvedAt: z.iso.datetime().nullable(),
    resolvedBy: userRefSchema.nullable(),
  }),
  permissions: z.object({
    canChat: z.boolean(),
    canUploadEvidence: z.boolean(),
    canManage: z.boolean(),
    canCallAdmin: z.boolean(),
    canVeto: z.boolean(),
  }),
});

export type MatchDetail = z.infer<typeof matchDetailSchema>;
export class MatchDetailDto extends createZodDto(matchDetailSchema) {}

export const chatMessageSchema = z.object({
  id: z.string(),
  user: userRefSchema.nullable().describe('null = mensagem do sistema'),
  isAdmin: z.boolean(),
  system: z.boolean(),
  text: z.string(),
  createdAt: z.iso.datetime(),
});

export type ChatMessageView = z.infer<typeof chatMessageSchema>;
export class ChatMessageViewDto extends createZodDto(chatMessageSchema) {}
export class ChatPageDto extends createZodDto(pageSchema(chatMessageSchema)) {}
