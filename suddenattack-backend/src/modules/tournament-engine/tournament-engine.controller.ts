import { Body, Controller, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth-user';
import { ApiAuth, CurrentUser, MinUserType } from '../../common/auth/decorators';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { TournamentDetailDto } from '../tournaments/dto/tournament.dto';
import { TournamentsService } from '../tournaments/tournaments.service';
import { ForceQueryDto, MatchResultDto } from './dto/engine.dto';
import { TournamentEngineService } from './tournament-engine.service';

const notFound = ApiNotFoundResponse({
  description: 'Torneio ou partida não encontrados',
  type: ErrorResponseDto,
});
const conflict = (description: string) =>
  ApiConflictResponse({ description, type: ErrorResponseDto });
const rule = (description: string) =>
  ApiUnprocessableEntityResponse({ description, type: ErrorResponseDto });

@ApiTags('tournament-engine')
@ApiAuth()
@MinUserType('admin')
@Controller('tournaments/:id')
export class TournamentEngineController {
  constructor(
    private readonly engine: TournamentEngineService,
    private readonly tournaments: TournamentsService,
  ) {}

  @Post('groups/generate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Gera a fase de grupos (admin)',
    description:
      'Sorteia os confirmados em groupCount grupos (rodízio) e cria os jogos todos contra todos. ' +
      'Apaga a tabela anterior; com partidas jogadas exige force=true. O mata-mata é gerado ' +
      'sozinho quando a última partida de grupo é encerrada.',
  })
  @ZodResponse({ status: 200, description: 'Torneio com os grupos', type: TournamentDetailDto })
  @notFound
  @conflict('Torneio fora de open/active ou partidas jogadas sem force')
  @rule('Estrutura sem grupos ou times insuficientes')
  async generateGroups(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query() query: ForceQueryDto,
  ) {
    await this.engine.generateGroups(user, id, query.force);
    return this.tournaments.getDetail(id, user);
  }

  @Post('bracket/generate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Gera a chave mata-mata (admin)',
    description:
      'Eliminação simples ou dupla (superior, inferior e grande final), com BYEs até a próxima ' +
      'potência de 2. Sem grupos: confirmados (seeds primeiro, o resto sorteado). Com grupos: ' +
      'classificados, depois que a fase de grupos termina. Com partidas jogadas exige force=true.',
  })
  @ZodResponse({ status: 200, description: 'Torneio com a chave', type: TournamentDetailDto })
  @notFound
  @conflict('Torneio fora de open/active ou partidas jogadas sem force')
  @rule('Times insuficientes, mais de 16 ou fase de grupos incompleta')
  async generateBracket(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query() query: ForceQueryDto,
  ) {
    await this.engine.generateBracket(user, id, query.force);
    return this.tournaments.getDetail(id, user);
  }

  @Put('matches/:matchId/result')
  @ApiOperation({
    summary: 'Lança ou corrige o resultado de uma partida (admin)',
    description:
      'Placar validado pelo formato (MD1 em rounds; MD3/MD5 em mapas). Avança o vencedor, manda o ' +
      'perdedor para a chave inferior e encerra o torneio quando a chave fica completa (campeão, ' +
      'colocações e pontos das faixas de premiação).',
  })
  @ZodResponse({ status: 200, description: 'Torneio atualizado', type: TournamentDetailDto })
  @notFound
  @conflict('Partidas seguintes já jogadas (correção) ou mata-mata já em andamento')
  @rule('Placar inválido, empate, partida sem confronto ou BYE, torneio não iniciado')
  async setResult(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
    @Body() dto: MatchResultDto,
  ) {
    await this.engine.setResult(user, id, matchId, dto);
    return this.tournaments.getDetail(id, user);
  }

  @Post('matches/:matchId/reopen')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Desfaz o resultado de uma partida (admin)',
    description: 'Só se as partidas seguintes ainda não foram jogadas. Pode reabrir o torneio.',
  })
  @ZodResponse({ status: 200, description: 'Torneio atualizado', type: TournamentDetailDto })
  @notFound
  @conflict('Partidas seguintes já jogadas')
  @rule('Partida sem resultado ou BYE')
  async reopen(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('matchId') matchId: string,
  ) {
    await this.engine.reopen(user, id, matchId);
    return this.tournaments.getDetail(id, user);
  }
}
