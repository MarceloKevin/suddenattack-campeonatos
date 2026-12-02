import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { imageUrlSchema } from '../../users/dto/user.dto';

export const MAP_NAME_MAX = 40;

const nameSchema = z
  .string({ error: 'Informe o nome do mapa.' })
  .trim()
  .min(1, 'Informe o nome do mapa.')
  .max(MAP_NAME_MAX, `O nome do mapa pode ter no máximo ${MAP_NAME_MAX} caracteres.`);

const imageSchema = z
  .string({ error: 'Adicione uma imagem do mapa.' })
  .trim()
  .min(1, 'Adicione uma imagem do mapa.')
  .pipe(imageUrlSchema)
  .describe('publicUrl de um upload kind=map_image');

export const createMapSchema = z.object({ name: nameSchema, imageUrl: imageSchema }).strict();

export class CreateMapDto extends createZodDto(createMapSchema) {}

export const updateMapSchema = z
  .object({
    name: nameSchema.optional(),
    imageUrl: imageSchema.optional(),
    active: z.boolean().optional().describe('true reativa um mapa desativado'),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Informe ao menos um campo (name, imageUrl ou active).',
  });

export class UpdateMapDto extends createZodDto(updateMapSchema) {}

export const listMapsQuerySchema = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true')
    .describe('Só admins: inclui mapas desativados'),
});

export class ListMapsQueryDto extends createZodDto(listMapsQuerySchema) {}

export const gameMapSchema = z.object({
  id: z.string(),
  name: z.string(),
  imageUrl: z.string(),
  active: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type GameMapView = z.infer<typeof gameMapSchema>;

export class GameMapDto extends createZodDto(gameMapSchema) {}

export class GameMapListDto extends createZodDto(z.object({ items: z.array(gameMapSchema) })) {}
