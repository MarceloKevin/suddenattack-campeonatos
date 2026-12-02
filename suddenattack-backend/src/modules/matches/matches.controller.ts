import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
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
import {
  AddEvidenceDto,
  ChatMessageDto,
  ChatMessageViewDto,
  ChatPageDto,
  ChatQueryDto,
  MapNumberParamDto,
  MapScoreDto,
  MatchDetailDto,
  ScheduleMatchDto,
  VetoActionDto,
} from './dto/match.dto';
import { MatchVetoService } from './match-veto.service';
import { MatchesService } from './matches.service';

const notFound = ApiNotFoundResponse({
  description: 'Partida não encontrada',
  type: ErrorResponseDto,
});
const forbidden = (description: string) =>
  ApiForbiddenResponse({ description, type: ErrorResponseDto });
const conflict = (description: string) =>
  ApiConflictResponse({ description, type: ErrorResponseDto });
const rule = (description: string) =>
  ApiUnprocessableEntityResponse({ description, type: ErrorResponseDto });

@ApiTags('matches')
@Controller('tournaments/:id/matches/:matchId')
export class MatchesController {
  constructor(
    private readonly matches: MatchesService,
    private readonly veto: MatchVetoService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Detalhe da partida',
    description:
      'Times com a escalação do torneio, veto, mapas jogados, provas, chamado ao admin e as ' +
      'permissões do usuário atual (canChat, canUploadEvidence, canManage, canCallAdmin, canVeto).',
  })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  get(
    @Param('id') id: string,
    @Param('matchId') matchId: string,
    @OptionalUser() viewer?: AuthUser,
  ) {
    return this.matches.getDetail(id, matchId, viewer);
  }

  @Put('schedule')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Agenda, transmissão e servidor da partida (admin)' })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  schedule(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
    @Body() dto: ScheduleMatchDto,
  ) {
    return this.matches.schedule(user, id, matchId, dto);
  }

  @Post('release')
  @HttpCode(200)
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Libera a partida (LIVE) (admin)', description: 'Idempotente.' })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  @conflict('Partida já encerrada')
  @rule('Sem confronto definido, BYE ou torneio não iniciado')
  release(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
  ) {
    return this.matches.release(user, id, matchId);
  }

  @Post('veto')
  @HttpCode(200)
  @ApiAuth()
  @ApiOperation({
    summary: 'Ban ou pick no veto de mapas',
    description:
      'Na ordem do formato, alternando a partir do time 1 (MD1: só bans; MD3: 2 bans, 2 picks, ' +
      'bans; MD5: 2 bans, 4 picks). O capitão age pelo próprio time; o admin, pelo lado da vez. ' +
      'O mapa que sobra é o decisivo.',
  })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  @forbidden('Nem capitão dos times nem admin')
  @conflict('Veto encerrado, mapa já usado ou partida encerrada')
  @rule('Fora da vez, ação errada, mapa fora do pool')
  async vetoAction(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
    @Body() dto: VetoActionDto,
  ) {
    await this.veto.act(user, id, matchId, dto);
    return this.matches.getDetail(id, matchId, user);
  }

  @Delete('veto')
  @HttpCode(200)
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Reseta o veto (admin)', description: 'Só sem placar nos mapas.' })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  @conflict('Partida encerrada ou mapas com placar')
  async resetVeto(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
  ) {
    await this.veto.reset(user, id, matchId);
    return this.matches.getDetail(id, matchId, user);
  }

  @Put('maps/:number/score')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Placar de um mapa jogado (admin)',
    description:
      'Rounds do mapa; o placar da série é derivado. Quando a série fecha (MD1: o mapa; MD3: 2; ' +
      'MD5: 3) o resultado é lançado e a chave avança; se uma correção a reabre, o resultado é desfeito.',
  })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  @conflict('Partidas seguintes já jogadas (correção)')
  @rule('Empate, mapa fora de ordem ou série já decidida')
  async setMapScore(
    @CurrentUser() user: AuthUser,
    @Param() params: MapNumberParamDto,
    @Body() dto: MapScoreDto,
  ) {
    await this.veto.setMapScore(user, params.id, params.matchId, params.number, dto);
    return this.matches.getDetail(params.id, params.matchId, user);
  }

  @Post('evidence')
  @ApiAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Envia um print da partida',
    description:
      'Jogadores escalados dos dois times e admins. Imagem via upload kind=match_evidence.',
  })
  @ZodResponse({ status: 201, description: 'Partida', type: MatchDetailDto })
  @notFound
  @forbidden('Não escalado na partida')
  @rule('Imagem inválida ou partida sem confronto')
  addEvidence(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
    @Body() dto: AddEvidenceDto,
  ) {
    return this.matches.addEvidence(user, id, matchId, dto);
  }

  @Get('chat')
  @ApiAuth()
  @ApiOperation({ summary: 'Mensagens do chat (escalados e admins), mais recentes primeiro' })
  @ZodResponse({ status: 200, description: 'Página de mensagens', type: ChatPageDto })
  @notFound
  @forbidden('Não escalado na partida')
  listChat(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
    @Query() query: ChatQueryDto,
  ) {
    return this.matches.listChat(user, id, matchId, query);
  }

  @Post('chat')
  @ApiAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Envia mensagem no chat da partida (escalados e admins)' })
  @ZodResponse({ status: 201, description: 'Mensagem', type: ChatMessageViewDto })
  @notFound
  @forbidden('Não escalado na partida')
  sendChat(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
    @Body() dto: ChatMessageDto,
  ) {
    return this.matches.sendChat(user, id, matchId, dto.text);
  }

  @Post('call-admin')
  @HttpCode(200)
  @ApiAuth()
  @ApiOperation({
    summary: 'Chama um admin para a partida',
    description:
      'Só jogadores escalados, uma vez por partida. Cria mensagem de sistema no chat e notifica os admins.',
  })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  @forbidden('Não escalado na partida')
  @conflict('Admin já chamado (MATCH_ADMIN_ALREADY_CALLED)')
  callAdmin(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
  ) {
    return this.matches.callAdmin(user, id, matchId);
  }

  @Post('admin-call/resolve')
  @HttpCode(200)
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Marca o chamado ao admin como atendido (admin)' })
  @ZodResponse({ status: 200, description: 'Partida', type: MatchDetailDto })
  @notFound
  @conflict('Chamado já atendido')
  @rule('Nenhum admin chamado')
  resolveAdminCall(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
  ) {
    return this.matches.resolveAdminCall(user, id, matchId);
  }
}
