import { Body, Controller, Get, HttpCode, Param, Patch, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth-user';
import {
  ApiAuth,
  CurrentUser,
  MinUserType,
  OptionalUser,
  Public,
} from '../../common/auth/decorators';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { AuthService } from '../auth/auth.service';
import {
  ChangePasswordDto,
  MeDto,
  PaginationQueryDto,
  PublicProfileDto,
  RecentMatchPageDto,
  SearchUsersQueryDto,
  UpdateMeDto,
  UpdateStatsDto,
  UserStatsDto,
  UserSummaryPageDto,
} from './dto/user.dto';
import { UsersService } from './users.service';

const notFound = ApiNotFoundResponse({
  description: 'Jogador não encontrado (USER_NOT_FOUND)',
  type: ErrorResponseDto,
});

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly auth: AuthService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Busca jogadores por nickname ou "conhecido como" (paginada)' })
  @ZodResponse({ status: 200, description: 'Página de jogadores', type: UserSummaryPageDto })
  search(@Query() query: SearchUsersQueryDto, @OptionalUser() viewer?: AuthUser) {
    return this.users.search(query, viewer);
  }

  @Patch('me')
  @ApiAuth()
  @ApiOperation({
    summary: 'Atualiza o próprio perfil (tela de configurações)',
    description:
      'Campos ausentes não mudam; null ou "" apagam. customUrl é sanitizada como no frontend. ' +
      'socialLinks aceita handle ou URL e guarda só o handle, substituindo o conjunto. ' +
      'avatarUrl/bannerUrl precisam ser a publicUrl de um upload próprio (POST /uploads/presign).',
  })
  @ZodResponse({ status: 200, description: 'Perfil atualizado', type: MeDto })
  @ApiBadRequestResponse({ description: 'Dados inválidos', type: ErrorResponseDto })
  @ApiConflictResponse({
    description: 'Nickname ou URL em uso (USER_NICKNAME_TAKEN / USER_CUSTOM_URL_TAKEN)',
    type: ErrorResponseDto,
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Imagem que não é upload próprio ou não foi enviada (UPLOAD_INVALID / UPLOAD_NOT_SENT)',
    type: ErrorResponseDto,
  })
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto) {
    return this.users.updateMe(user.id, dto);
  }

  @Patch('me/password')
  @HttpCode(204)
  @ApiAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Troca a senha',
    description: 'Exige a senha atual. As outras sessões são encerradas; esta continua válida.',
  })
  @ApiNoContentResponse({ description: 'Senha alterada' })
  @ApiUnprocessableEntityResponse({
    description:
      'Senha atual incorreta ou igual à nova (USER_CURRENT_PASSWORD_INVALID / USER_PASSWORD_UNCHANGED)',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({ description: 'Muitas tentativas', type: ErrorResponseDto })
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    await this.auth.changePassword(user, dto.currentPassword, dto.newPassword);
  }

  @Public()
  @Get(':idOrCustomUrl')
  @ApiOperation({
    summary: 'Perfil público por ID ou URL personalizada',
    description:
      'Sem e-mail. Inclui time atual, estatísticas, títulos por formato, últimas colocações, ' +
      'partidas recentes e redes sociais. Contas desativadas só aparecem para admins.',
  })
  @ZodResponse({ status: 200, description: 'Perfil do jogador', type: PublicProfileDto })
  @notFound
  getProfile(@Param('idOrCustomUrl') idOrCustomUrl: string, @OptionalUser() viewer?: AuthUser) {
    return this.users.getProfile(idOrCustomUrl, viewer);
  }

  @Public()
  @Get(':id/matches')
  @ApiOperation({ summary: 'Partidas concluídas do jogador, mais recentes primeiro (paginada)' })
  @ZodResponse({ status: 200, description: 'Página de partidas', type: RecentMatchPageDto })
  @notFound
  listMatches(
    @Param('id') id: string,
    @Query() query: PaginationQueryDto,
    @OptionalUser() viewer?: AuthUser,
  ) {
    return this.users.listMatches(id, query, viewer);
  }

  @Patch(':id/stats')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Edita K/D, headshots e MVPs do jogador (admin)',
    description: 'Partidas, vitórias, derrotas e win rate são calculados e não podem ser editados.',
  })
  @ZodResponse({ status: 200, description: 'Estatísticas atualizadas', type: UserStatsDto })
  @notFound
  updateStats(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStatsDto,
  ) {
    return this.users.updateStats(actor, id, dto);
  }
}
