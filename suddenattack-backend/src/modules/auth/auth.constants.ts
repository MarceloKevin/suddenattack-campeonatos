import { API_PREFIX } from '../../common/http/api-prefix';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const REFRESH_COOKIE_NAME = 'sa_refresh';
/** O navegador só envia o refresh token para as rotas de auth. */
export const REFRESH_COOKIE_PATH = `/${API_PREFIX}/auth`;

/** Por IP. */
export const LOGIN_THROTTLE = { limit: 5, ttl: 60_000 };
export const REGISTER_THROTTLE = { limit: 5, ttl: 10 * 60_000 };
