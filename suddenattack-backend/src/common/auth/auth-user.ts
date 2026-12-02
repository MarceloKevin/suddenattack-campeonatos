import type { UserType } from '../../generated/prisma/client';

/** Usuário autenticado, anexado à requisição pelo JwtAuthGuard. */
export interface AuthUser {
  id: string;
  sessionId: string;
  nickname: string;
  userType: UserType;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}
