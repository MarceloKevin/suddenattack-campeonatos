import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** `?cursor=&limit=` (AGENTS.md §3). O cursor é opaco para o cliente. */
export const paginationQuerySchema = z.object({
  cursor: z
    .string()
    .max(200)
    .optional()
    .transform((value) => (value ? decodeCursor(value) : undefined)),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z
      .string()
      .nullable()
      .describe('Passe em ?cursor= para a próxima página; null = fim'),
  });

export const encodeCursor = (id: string): string => Buffer.from(id, 'utf8').toString('base64url');

export const decodeCursor = (cursor: string): string =>
  Buffer.from(cursor, 'base64url').toString('utf8');

/**
 * Argumentos de paginação por cursor do Prisma: busca `limit + 1` para saber se há próxima
 * página. A ordenação da consulta precisa terminar em `id` para ser estável.
 */
export const cursorArgs = ({ cursor, limit }: PaginationQuery) => ({
  take: limit + 1,
  ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
});

/** Corta o item extra buscado por `cursorArgs` e monta o próximo cursor. */
export function toPage<Row extends { id: string }, T>(
  rows: Row[],
  { limit }: PaginationQuery,
  map: (row: Row) => T,
): Page<T> {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(map),
    nextCursor: hasMore && last ? encodeCursor(last.id) : null,
  };
}
