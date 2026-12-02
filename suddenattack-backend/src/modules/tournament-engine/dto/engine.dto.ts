import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { MAX_SCORE } from '../domain/score';

export const forceQuerySchema = z.object({
  force: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true')
    .describe('true = gera de novo mesmo com partidas jogadas (descarta os resultados)'),
});

export class ForceQueryDto extends createZodDto(forceQuerySchema) {}

const scoreSchema = z
  .number()
  .int('O placar precisa ser um número inteiro.')
  .min(0, 'O placar não pode ser negativo.')
  .max(MAX_SCORE, `O placar vai até ${MAX_SCORE}.`);

export const matchResultSchema = z
  .object({
    score1: scoreSchema.describe('MD1: rounds (ex.: 13); MD3/MD5: mapas vencidos'),
    score2: scoreSchema,
    winner: z.enum(['team1', 'team2']),
    wo: z.boolean().default(false).describe('W.O.: vencedor fica com max(placar, 1), perdedor 0'),
    date: z.iso
      .datetime({ offset: true })
      .nullish()
      .describe('Data/hora do jogo; ausente mantém a agendada'),
  })
  .strict()
  .transform((value) => ({
    score1: value.score1,
    score2: value.score2,
    winner: value.winner === 'team1' ? ('TEAM1' as const) : ('TEAM2' as const),
    wo: value.wo,
    date: value.date ? new Date(value.date) : undefined,
  }));

export class MatchResultDto extends createZodDto(matchResultSchema) {}
