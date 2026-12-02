import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth-user';
import { ApiAuth, CurrentUser, Public } from '../../common/auth/decorators';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './auth-cookie';
import { LOGIN_THROTTLE, REFRESH_COOKIE_NAME, REGISTER_THROTTLE } from './auth.constants';
import { AuthService, type AuthResult, type RequestContext } from './auth.service';
import {
  AccessTokenDto,
  AuthResponseDto,
  LoginDto,
  MeDto,
  RegisterDto,
  type Me,
} from './dto/auth.dto';

const contextOf = (request: FastifyRequest): RequestContext => ({
  userAgent: request.headers['user-agent'],
  ip: request.ip,
});

const respond = (reply: FastifyReply, result: AuthResult) => {
  setRefreshCookie(reply, result.refreshToken, result.refreshExpiresAt);
  return {
    accessToken: result.accessToken,
    tokenType: 'Bearer' as const,
    expiresIn: result.expiresIn,
    user: result.user,
  };
};

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: REGISTER_THROTTLE })
  @ApiOperation({
    summary: 'Cria a conta e já inicia a sessão',
    description: `Retorna o access token no corpo e grava o refresh token no cookie httpOnly \`${REFRESH_COOKIE_NAME}\`.`,
  })
  @ZodResponse({ status: 201, description: 'Conta criada', type: AuthResponseDto })
  @ApiBadRequestResponse({ description: 'Dados inválidos', type: ErrorResponseDto })
  @ApiConflictResponse({
    description: 'E-mail ou nickname já em uso (USER_EMAIL_TAKEN / USER_NICKNAME_TAKEN)',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({ description: 'Muitas tentativas', type: ErrorResponseDto })
  async register(
    @Body() dto: RegisterDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return respond(reply, await this.auth.register(dto, contextOf(request)));
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: LOGIN_THROTTLE })
  @ApiOperation({
    summary: 'Entra com e-mail e senha',
    description: `Retorna o access token no corpo e grava o refresh token no cookie httpOnly \`${REFRESH_COOKIE_NAME}\`.`,
  })
  @ZodResponse({ status: 200, description: 'Sessão iniciada', type: AuthResponseDto })
  @ApiUnauthorizedResponse({
    description: 'E-mail ou senha inválidos (AUTH_INVALID_CREDENTIALS)',
    type: ErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Conta desativada (AUTH_ACCOUNT_DISABLED)',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({ description: 'Muitas tentativas', type: ErrorResponseDto })
  async login(
    @Body() dto: LoginDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return respond(reply, await this.auth.login(dto, contextOf(request)));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiCookieAuth(REFRESH_COOKIE_NAME)
  @ApiOperation({
    summary: 'Gera um novo access token a partir do cookie de refresh',
    description:
      'O refresh token é rotacionado a cada uso. Reapresentar um token já usado encerra todas ' +
      'as sessões do usuário (AUTH_REFRESH_REUSED). Faça uma chamada de refresh por vez.',
  })
  @ZodResponse({ status: 200, description: 'Novo access token', type: AccessTokenDto })
  @ApiUnauthorizedResponse({
    description:
      'Cookie ausente, expirado ou reutilizado (AUTH_REFRESH_INVALID / AUTH_REFRESH_REUSED)',
    type: ErrorResponseDto,
  })
  async refresh(@Req() request: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    try {
      const tokens = await this.auth.refresh(readRefreshCookie(request), contextOf(request));
      setRefreshCookie(reply, tokens.refreshToken, tokens.refreshExpiresAt);
      return {
        accessToken: tokens.accessToken,
        tokenType: 'Bearer' as const,
        expiresIn: tokens.expiresIn,
      };
    } catch (error) {
      clearRefreshCookie(reply);
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiCookieAuth(REFRESH_COOKIE_NAME)
  @ApiOperation({ summary: 'Encerra a sessão deste navegador (idempotente)' })
  @ApiNoContentResponse({ description: 'Sessão encerrada e cookie removido' })
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logout(readRefreshCookie(request));
    clearRefreshCookie(reply);
  }

  @Post('logout-all')
  @HttpCode(204)
  @ApiAuth()
  @ApiOperation({ summary: 'Encerra todas as sessões do usuário, em todos os dispositivos' })
  @ApiNoContentResponse({ description: 'Sessões encerradas e cookie removido' })
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logoutAll(user.id);
    clearRefreshCookie(reply);
  }

  @Get('me')
  @ApiAuth()
  @ApiOperation({ summary: 'Usuário logado, com o time atual' })
  @ZodResponse({ status: 200, description: 'Usuário logado', type: MeDto })
  me(@CurrentUser() user: AuthUser): Promise<Me> {
    return this.auth.getMe(user.id);
  }
}
