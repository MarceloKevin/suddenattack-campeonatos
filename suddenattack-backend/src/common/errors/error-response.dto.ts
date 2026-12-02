import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const errorResponseSchema = z.object({
  statusCode: z.number().int().describe('Status HTTP'),
  code: z.string().describe('Código estável do erro (UPPER_SNAKE_CASE)'),
  message: z.string().describe('Mensagem em português, pronta para exibir'),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export class ErrorResponseDto extends createZodDto(errorResponseSchema) {}
