import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import type { UserType } from '../../generated/prisma/client';
import { AppException } from '../errors/app.exception';
import { Errors } from '../errors/error-catalog';
import { MIN_USER_TYPE_KEY } from './decorators';
import { hasMinUserType } from './user-type';

/** Aplica @MinUserType(...). Roda depois do JwtAuthGuard (ambos globais, nessa ordem). */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<UserType | undefined>(MIN_USER_TYPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const user = context.switchToHttp().getRequest<FastifyRequest>().user;
    if (!user) throw new AppException(Errors.AUTH_UNAUTHENTICATED);
    if (!hasMinUserType(user.userType, required)) throw new AppException(Errors.FORBIDDEN);
    return true;
  }
}
