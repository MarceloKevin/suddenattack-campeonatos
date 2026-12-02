/**
 * Colunas que guardam URL de upload. O job de limpeza só apaga uploads que não aparecem em
 * nenhuma delas: ao criar uma coluna nova com URL de upload, inclua-a aqui, senão os arquivos
 * dela serão apagados depois de 24 h.
 */
export const UPLOAD_URL_COLUMNS = [
  { table: 'users', column: 'avatar_url' },
  { table: 'users', column: 'banner_url' },
  { table: 'teams', column: 'logo_url' },
  { table: 'teams', column: 'banner_url' },
  { table: 'tournaments', column: 'banner_url' },
  { table: 'game_maps', column: 'image_url' },
  { table: 'feed_post_images', column: 'url' },
  { table: 'match_evidence', column: 'image_url' },
  { table: 'player_reports', column: 'evidence_url' },
] as const;

/** Condição SQL "a URL do upload `u` não é usada em lugar nenhum" (identificadores fixos acima). */
export const notReferencedSql = (uploadAlias: string): string =>
  UPLOAD_URL_COLUMNS.map(
    ({ table, column }) =>
      `NOT EXISTS (SELECT 1 FROM "${table}" ref WHERE ref."${column}" = ${uploadAlias}.url)`,
  ).join('\n  AND ');
