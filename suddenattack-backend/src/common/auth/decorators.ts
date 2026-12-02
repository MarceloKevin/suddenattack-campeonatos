import {
  applyDecorators,
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import type { UserType } from '../../generated/prisma/client';
import { AppException } from '../errors/app.exception';
import { Errors } from '../errors/error-catalog';
import { ErrorResponseDto } from '../errors/error-response.dto';
import type { AuthUser } from './auth-user';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const MIN_USER_TYPE_KEY = 'auth:minUserType';

/** Libera a rota sem login. Se vier um access token válido, o usuário ainda é anexado. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Exige tipo de conta igual ou superior (admin_master > admin_full > admin > streamer > player). */
export const MinUserType = (type: UserType) =>
  applyDecorators(
    SetMetadata(MIN_USER_TYPE_KEY, type),
    ApiForbiddenResponse({
      description: `Requer conta ${type} ou superior (code FORBIDDEN)`,
      type: ErrorResponseDto,
    }),
  );

/** Documenta no Swagger que a rota exige access token. */
export const ApiAuth = () =>
  applyDecorators(
    ApiBearerAuth(),
    ApiUnauthorizedResponse({
      description: 'Sem login ou access token inválido/expirado',
      type: ErrorResponseDto,
    }),
  );

/** Em rotas @Public(): usuário logado, se o access token for válido; senão undefined. */
export const OptionalUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser | undefined =>
    context.switchToHttp().getRequest<FastifyRequest>().user,
);

/** Usuário autenticado da requisição (rotas não públicas). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const user = context.switchToHttp().getRequest<FastifyRequest>().user;
    if (!user) throw new AppException(Errors.AUTH_UNAUTHENTICATED);
    return user;
  },
);
