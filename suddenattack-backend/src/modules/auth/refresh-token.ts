import { createHmac, randomBytes } from 'node:crypto';

/** Token opaco de 256 bits; só o cliente (cookie) conhece o valor em claro. */
export const generateRefreshToken = (): string => randomBytes(32).toString('base64url');

/** O banco guarda apenas o HMAC: um vazamento da tabela sessions não permite renovar sessões. */
export const hashRefreshToken = (token: string, secret: string): string =>
  createHmac('sha256', secret).update(token).digest('hex');
