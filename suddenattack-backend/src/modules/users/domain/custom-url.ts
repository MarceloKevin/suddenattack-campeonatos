/** Porta de sanitizeCustomUrl (pages/Settings.tsx do frontend). */
export const sanitizeCustomUrl = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 32);

export const CUSTOM_URL_MIN_LENGTH = 3;

/** IDs são cuid ("c" + 24 caracteres); uma URL igual a um ID tornaria /users/:idOrCustomUrl ambíguo. */
export const looksLikeUserId = (value: string): boolean => /^c[a-z0-9]{24}$/.test(value);
