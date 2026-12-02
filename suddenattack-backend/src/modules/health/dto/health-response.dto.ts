import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  checks: z.object({
    database: z.literal('up'),
    redis: z.literal('up'),
    storage: z.literal('up'),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export class HealthResponseDto extends createZodDto(healthResponseSchema) {}
