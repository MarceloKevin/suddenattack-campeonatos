import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { userRefSchema } from '../../teams/dto/team.dto';
import { playerEntrySchema, teamEntrySchema } from '../../tournaments/dto/tournament.dto';

const userIdsSchema = z.array(z.string().trim().min(1)).max(10);

export const registerTeamEntrySchema = z
  .object({
    lineupPlayerIds: userIdsSchema.describe('Exatamente 5 titulares, membros ativos do time'),
    reservePlayerIds: userIdsSchema.default([]).describe('Até 2 reservas'),
  })
  .strict();

export class RegisterTeamEntryDto extends createZodDto(registerTeamEntrySchema) {}

export const updateTeamEntrySchema = z
  .object({
    confirmed: z.boolean().optional(),
    seed: z.number().int().min(1).max(1024).nullable().optional().describe('null = sem seed'),
  })
  .strict()
  .refine((value) => value.confirmed !== undefined || value.seed !== undefined, {
    message: 'Informe confirmed ou seed.',
  });

export class UpdateTeamEntryDto extends createZodDto(updateTeamEntrySchema) {}

export class UpdatePlayerEntryDto extends createZodDto(
  z.object({ confirmed: z.boolean() }).strict(),
) {}

export class TeamEntryDto extends createZodDto(teamEntrySchema) {}
export class PlayerEntryDto extends createZodDto(playerEntrySchema) {}

export const mixDrawResultSchema = z.object({
  teamCount: z.number().int(),
  leftOut: z.number().int().describe('Aprovados que ficaram sem time'),
  leftOutPlayers: z.array(userRefSchema),
  seed: z.string().describe('Semente do sorteio (hex), também gravada no AuditLog'),
  teams: z.array(teamEntrySchema),
});

export type MixDrawResultView = z.infer<typeof mixDrawResultSchema>;
export class MixDrawResultDto extends createZodDto(mixDrawResultSchema) {}
