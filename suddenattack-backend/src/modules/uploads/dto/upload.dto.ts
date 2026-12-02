import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  ALLOWED_MIME_TYPES,
  formatMegabytes,
  UPLOAD_KINDS,
  UPLOAD_MAX_BYTES,
} from '../upload-rules';

export const presignUploadSchema = z
  .object({
    kind: z.enum(UPLOAD_KINDS).describe('Onde a imagem será usada (define o limite de tamanho)'),
    mimeType: z.enum(ALLOWED_MIME_TYPES, { error: 'Envie uma imagem PNG, JPEG ou WebP.' }),
    size: z
      .number()
      .int()
      .positive('O arquivo está vazio.')
      .describe('Tamanho exato do arquivo, em bytes'),
  })
  .superRefine((value, ctx) => {
    const max = UPLOAD_MAX_BYTES[value.kind];
    if (value.size > max) {
      ctx.addIssue({
        code: 'custom',
        path: ['size'],
        message: `A imagem pode ter no máximo ${formatMegabytes(max)}.`,
      });
    }
  });

export class PresignUploadDto extends createZodDto(presignUploadSchema) {}

export const presignedUploadSchema = z.object({
  uploadId: z.string(),
  uploadUrl: z.string().describe('Faça um PUT do arquivo nesta URL'),
  method: z.literal('PUT'),
  headers: z
    .object({ 'Content-Type': z.string() })
    .describe('Envie exatamente estes headers no PUT'),
  publicUrl: z.string().describe('URL final da imagem: envie-a ao endpoint do recurso'),
  key: z.string(),
  expiresAt: z.iso.datetime().describe('Validade da uploadUrl'),
});

export type PresignedUpload = z.infer<typeof presignedUploadSchema>;

export class PresignedUploadDto extends createZodDto(presignedUploadSchema) {}
