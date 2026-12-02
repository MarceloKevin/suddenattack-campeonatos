import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../../../common/pagination/pagination';
import { teamRefSchema, userRefSchema } from '../../teams/dto/team.dto';
import type { TournamentStructure } from '../../../generated/prisma/client';
import { imageUrlSchema } from '../../users/dto/user.dto';
import { findOverlappingPlace, normalizePrizeTier } from '../domain/prize-tiers';

/** PRIZE_TEXT_LIMIT do PrizeTiersEditor (também usado na descrição). */
export const TEXT_LIMIT = 500;

const formatSchema = z.enum(['MD1', 'MD3', 'MD5']);
const STRUCTURES = [
  'single_elim',
  'double_elim',
  'groups_single_elim',
  'groups_double_elim',
  'mix_single_elim',
] as const satisfies readonly TournamentStructure[];
const structureSchema = z.enum(STRUCTURES);
const statusSchema = z.enum(['draft', 'open', 'active', 'finished']);

const dateInputSchema = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })], {
    error: 'Informe uma data válida (AAAA-MM-DD ou ISO 8601).',
  })
  .describe('"2026-11-05" (dia inteiro, horário de Brasília) ou ISO 8601');

const phaseFormatsSchema = z
  .object({
    groups: formatSchema.optional(),
    knockout: formatSchema.optional(),
    final: formatSchema.optional(),
    winnersFinal: formatSchema.optional().describe('Só dupla eliminação; padrão = final'),
    losersFinal: formatSchema.optional().describe('Só dupla eliminação; padrão = final'),
  })
  .strict();

// ---------------------------------------------------------------------------------------
// Premiação, regras e mapas (também usados nos PUT)
// ---------------------------------------------------------------------------------------

const prizeTierInputSchema = z
  .object({
    type: z.enum(['single', 'range']),
    from: z.number().int().min(1).max(1000),
    to: z.number().int().min(1).max(1000),
    reward: z.string().trim().max(TEXT_LIMIT).default(''),
    points: z.number().int().min(0).max(100_000).default(0).describe('Pontos de ranking por time'),
  })
  .superRefine((tier, ctx) => {
    if (tier.type === 'range' && tier.to < tier.from) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'A posição final deve ser maior ou igual à posição inicial.',
      });
    }
    if (!tier.reward && tier.points === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Cada faixa precisa de um prêmio, de pontos de ranking ou dos dois.',
      });
    }
  })
  .transform((tier) =>
    normalizePrizeTier({
      type: tier.type,
      fromPlace: tier.from,
      toPlace: tier.to,
      reward: tier.reward,
      points: tier.points,
    }),
  );

export const prizeTiersSchema = z
  .array(prizeTierInputSchema)
  .min(1, 'Adicione ao menos uma premiação com prêmio ou pontos preenchidos.')
  .max(50)
  .superRefine((tiers, ctx) => {
    const place = findOverlappingPlace(tiers);
    if (place !== null) {
      ctx.addIssue({
        code: 'custom',
        message: `As faixas de premiação não podem repetir colocações (${place}º colocado em mais de uma faixa).`,
      });
    }
  });

/** Tópicos sem título ou sem itens são descartados, como no EditTournament. */
export const rulesSchema = z
  .array(
    z.object({
      title: z.string().trim().max(80),
      items: z.array(z.string().trim().max(TEXT_LIMIT)).max(50),
    }),
  )
  .max(30)
  .transform((topics) =>
    topics
      .map((t) => ({ title: t.title, items: t.items.filter(Boolean) }))
      .filter((t) => t.title && t.items.length > 0),
  )
  .refine((topics) => topics.length > 0, {
    message: 'Adicione ao menos um tópico com título e uma regra.',
  });

export const mapIdsSchema = z
  .array(z.string().min(1))
  .min(1, 'Selecione ao menos um mapa para o torneio.')
  .max(30)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'Mapa repetido no pool.' })
  .describe('IDs do catálogo, na ordem de exibição');

export class PutPrizeTiersDto extends createZodDto(z.object({ prizeTiers: prizeTiersSchema })) {}
export class PutRulesDto extends createZodDto(z.object({ rules: rulesSchema })) {}
export class PutMapsDto extends createZodDto(z.object({ mapIds: mapIdsSchema })) {}

// ---------------------------------------------------------------------------------------
// Criação e edição
// ---------------------------------------------------------------------------------------

const nameSchema = z.string().trim().min(1, 'Informe o nome do torneio.').max(80);
const tagSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{2,12}$/, 'A TAG deve ter de 2 a 12 letras ou números.')
  .transform((tag) => tag.toUpperCase());
const descriptionSchema = z
  .string()
  .trim()
  .max(TEXT_LIMIT, `A descrição pode ter no máximo ${TEXT_LIMIT} caracteres.`);
const shortTextSchema = z.string().trim().max(120);
const maxTeamsSchema = z
  .number()
  .int('Informe um número inteiro maior ou igual a 2.')
  .min(2, 'Informe um número inteiro maior ou igual a 2.')
  .max(256);
const maxPlayersSchema = z.number().int().min(1).max(1280).describe('Só MIX (mínimo 10)');
const groupCountSchema = z.number().int().min(2).max(8).describe('Só estruturas com grupos');
const qualifySchema = z.number().int().min(1).max(4).describe('Só estruturas com grupos');

export const createTournamentSchema = z
  .object({
    name: nameSchema,
    tag: tagSchema.optional().describe('Padrão: nome em maiúsculas, sem espaços, até 8 caracteres'),
    description: descriptionSchema.optional(),
    bannerUrl: imageUrlSchema.optional().describe('publicUrl de upload kind=tournament_banner'),
    status: z.enum(['draft', 'open']).default('draft'),
    structure: structureSchema.default('single_elim'),
    phaseFormats: phaseFormatsSchema.optional(),
    startDate: dateInputSchema,
    endDate: dateInputSchema,
    maxTeams: maxTeamsSchema.optional().describe('Obrigatório fora do MIX; no MIX é calculado'),
    maxPlayers: maxPlayersSchema.optional(),
    groupCount: groupCountSchema.optional(),
    qualifyPerGroup: qualifySchema.optional(),
    prizePool: shortTextSchema.optional().describe('Resumo da premiação (texto livre)'),
    server: shortTextSchema.optional(),
    prizeTiers: prizeTiersSchema,
    rules: rulesSchema.optional().describe('Padrão: tópico "Geral" do protótipo'),
    mapIds: mapIdsSchema.optional().describe('Padrão: todos os mapas ativos'),
  })
  .strict();

export type CreateTournamentInput = z.infer<typeof createTournamentSchema>;
export class CreateTournamentDto extends createZodDto(createTournamentSchema) {}

/** Ausente = não altera; null = apaga. Premiação, regras, mapas e status têm endpoints próprios. */
export const updateTournamentSchema = z
  .object({
    name: nameSchema.optional(),
    tag: tagSchema.optional(),
    description: descriptionSchema.nullish(),
    bannerUrl: imageUrlSchema.nullish(),
    structure: structureSchema.optional(),
    phaseFormats: phaseFormatsSchema.optional(),
    startDate: dateInputSchema.optional(),
    endDate: dateInputSchema.optional(),
    maxTeams: maxTeamsSchema.optional(),
    maxPlayers: maxPlayersSchema.nullish(),
    groupCount: groupCountSchema.nullish(),
    qualifyPerGroup: qualifySchema.nullish(),
    prizePool: shortTextSchema.nullish(),
    server: shortTextSchema.nullish(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Informe ao menos um campo.' });

export type UpdateTournamentInput = z.infer<typeof updateTournamentSchema>;
export class UpdateTournamentDto extends createZodDto(updateTournamentSchema) {}

export class ChangeStatusDto extends createZodDto(z.object({ status: statusSchema })) {}

export const listTournamentsQuerySchema = paginationQuerySchema.extend({
  status: statusSchema.optional().describe('Rascunhos só aparecem para admins'),
  structure: structureSchema.optional(),
  search: z.string().trim().max(60).optional().describe('Trecho do nome ou da TAG'),
});

export class ListTournamentsQueryDto extends createZodDto(listTournamentsQuerySchema) {}

// ---------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------

const entryRefSchema = z.object({
  entryId: z.string(),
  teamId: z.string().nullable(),
  name: z.string(),
  tag: z.string(),
  logoUrl: z.string().nullable(),
});

const phaseFormatsResponseSchema = z.object({
  groups: formatSchema,
  knockout: formatSchema,
  final: formatSchema,
  winnersFinal: formatSchema,
  losersFinal: formatSchema,
});

const registrationsSchema = z.object({
  registered: z.number().int(),
  confirmed: z.number().int(),
  limit: z.number().int().describe('maxPlayers no MIX; maxTeams nos demais'),
  unit: z.enum(['teams', 'players']),
});

export const tournamentSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  tag: z.string(),
  bannerUrl: z.string().nullable(),
  status: statusSchema,
  structure: structureSchema,
  startDate: z.iso.datetime(),
  endDate: z.iso.datetime(),
  prizePool: z.string().nullable(),
  maxTeams: z.number().int(),
  maxPlayers: z.number().int().nullable(),
  registrations: registrationsSchema,
  champion: entryRefSchema.nullable(),
});

export type TournamentSummary = z.infer<typeof tournamentSummarySchema>;
export class TournamentPageDto extends createZodDto(pageSchema(tournamentSummarySchema)) {}

const matchSchema = z.object({
  id: z.string(),
  matchNumber: z.number().int(),
  stage: z.enum(['GROUP', 'BRACKET']),
  groupId: z.string().nullable(),
  round: z.string().nullable(),
  bracketSide: z.enum(['winners', 'losers', 'grand']).nullable(),
  status: z.enum(['SCHEDULED', 'LIVE', 'COMPLETED']),
  format: formatSchema,
  team1: entryRefSchema.nullable().describe('null = a definir'),
  team2: entryRefSchema.nullable(),
  team1Score: z.number().int(),
  team2Score: z.number().int(),
  winnerEntryId: z.string().nullable(),
  wo: z.boolean(),
  isBye: z.boolean(),
  scheduledAt: z.iso.datetime().nullable(),
  streamUrl: z.string().nullable(),
  nextMatchId: z.string().nullable(),
  nextMatchSlot: z.enum(['TEAM1', 'TEAM2']).nullable(),
  loserNextMatchId: z.string().nullable(),
  loserNextMatchSlot: z.enum(['TEAM1', 'TEAM2']).nullable(),
});

export type TournamentMatchView = z.infer<typeof matchSchema>;

export const teamEntrySchema = entryRefSchema.extend({
  team: teamRefSchema.nullable(),
  isMixTeam: z.boolean(),
  seed: z.number().int().nullable(),
  confirmed: z.boolean(),
  registeredAt: z.iso.datetime(),
  lineup: z.array(userRefSchema).describe('No MIX: os jogadores sorteados para o time'),
  reserves: z.array(userRefSchema),
});

export type TeamEntryView = z.infer<typeof teamEntrySchema>;

export const playerEntrySchema = z.object({
  user: userRefSchema,
  confirmed: z.boolean(),
  registeredAt: z.iso.datetime(),
  mixTeamEntryId: z.string().nullable().describe('Time sorteado; null = sem time'),
});

export type PlayerEntryView = z.infer<typeof playerEntrySchema>;

export const tournamentDetailSchema = tournamentSummarySchema.extend({
  description: z.string().nullable(),
  server: z.string().nullable(),
  groupCount: z.number().int().nullable(),
  qualifyPerGroup: z.number().int().nullable(),
  createdAt: z.iso.datetime(),
  format: formatSchema.describe('Legado: formato do mata-mata'),
  phaseFormats: phaseFormatsResponseSchema.describe('Resolvidos como em resolvePhaseFormats'),
  prizeTiers: z.array(
    z.object({
      id: z.string(),
      type: z.enum(['single', 'range']),
      from: z.number().int(),
      to: z.number().int(),
      reward: z.string(),
      points: z.number().int(),
      label: z.string().describe('Ex.: "4º AO 8º COLOCADO"'),
      prize: z.string().describe('Ex.: "R$ 300 + 100 pontos"'),
    }),
  ),
  podiumPrizes: z
    .object({
      first: z.string().nullable(),
      second: z.string().nullable(),
      third: z.string().nullable(),
    })
    .describe('Derivados das faixas'),
  rules: z.array(z.object({ id: z.string(), title: z.string(), items: z.array(z.string()) })),
  maps: z.array(
    z.object({ id: z.string(), name: z.string(), imageUrl: z.string(), active: z.boolean() }),
  ),
  entries: z
    .array(teamEntrySchema)
    .describe('Times inscritos (confirmados ou não) e times sorteados do MIX'),
  playerEntries: z.array(playerEntrySchema).describe('Inscrições individuais (MIX)'),
  groups: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      order: z.number().int(),
      standings: z.array(
        z.object({
          position: z.number().int(),
          entry: entryRefSchema,
          played: z.number().int(),
          wins: z.number().int(),
          draws: z.number().int(),
          losses: z.number().int(),
          roundsFor: z.number().int(),
          roundsAgainst: z.number().int(),
          roundDiff: z.number().int(),
          points: z.number().int(),
          qualifies: z.boolean(),
        }),
      ),
    }),
  ),
  matches: z.array(matchSchema).describe('Partidas da fase de grupos'),
  bracket: z.array(matchSchema).describe('Partidas da chave (mata-mata)'),
});

export type TournamentDetail = z.infer<typeof tournamentDetailSchema>;
export class TournamentDetailDto extends createZodDto(tournamentDetailSchema) {}
