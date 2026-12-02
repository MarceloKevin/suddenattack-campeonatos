import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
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
  ChangeStatusDto,
  CreateTournamentDto,
  ListTournamentsQueryDto,
  PutMapsDto,
  PutPrizeTiersDto,
  PutRulesDto,
  TournamentDetailDto,
  TournamentPageDto,
  UpdateTournamentDto,
} from './dto/tournament.dto';
import { TournamentsService } from './tournaments.service';

const notFound = ApiNotFoundResponse({
  description: 'Torneio não encontrado (rascunhos só aparecem para admins)',
  type: ErrorResponseDto,
});
const invalidSettings = ApiUnprocessableEntityResponse({
  description:
    'Combinação inválida: maxPlayers fora do MIX, grupos fora de estrutura com grupos, datas… ' +
    '(TOURNAMENT_INVALID_SETTINGS)',
  type: ErrorResponseDto,
});

@ApiTags('tournaments')
@Controller('tournaments')
export class TournamentsController {
  constructor(private readonly tournaments: TournamentsService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Lista torneios com contagem de inscritos e confirmados (paginada)',
    description: 'Mais recentes primeiro. Rascunhos só aparecem para admins.',
  })
  @ZodResponse({ status: 200, description: 'Página de torneios', type: TournamentPageDto })
  list(@Query() query: ListTournamentsQueryDto, @OptionalUser() viewer?: AuthUser) {
    return this.tournaments.list(query, viewer);
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Torneio completo',
    description:
      'Info, formatos por fase resolvidos, premiação, regras, pool de mapas, inscrições (times e ' +
      'jogadores do MIX), grupos com classificação, chave, partidas e campeão.',
  })
  @ZodResponse({ status: 200, description: 'Torneio', type: TournamentDetailDto })
  @notFound
  get(@Param('id') id: string, @OptionalUser() viewer?: AuthUser) {
    return this.tournaments.getDetail(id, viewer);
  }

  @Post()
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Cria um torneio (admin)' })
  @ZodResponse({ status: 201, description: 'Torneio criado', type: TournamentDetailDto })
  @invalidSettings
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTournamentDto) {
    return this.tournaments.create(user, dto);
  }

  @Patch(':id')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Edita informações, estrutura, limites e formatos (admin)',
    description:
      'Estrutura, limites e formatos só mudam antes de existirem partidas e enquanto o torneio ' +
      'não começou (TOURNAMENT_LOCKED).',
  })
  @ZodResponse({ status: 200, description: 'Torneio atualizado', type: TournamentDetailDto })
  @notFound
  @invalidSettings
  @ApiConflictResponse({ description: 'Estrutura travada', type: ErrorResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateTournamentDto) {
    return this.tournaments.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Exclui um torneio em rascunho ou aberto, sem partidas (admin)' })
  @ApiNoContentResponse({ description: 'Torneio excluído' })
  @notFound
  @ApiConflictResponse({ description: 'TOURNAMENT_NOT_DELETABLE', type: ErrorResponseDto })
  async delete(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.tournaments.delete(user, id);
  }

  @Put(':id/prize-tiers')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Substitui a tabela de premiação (admin)',
    description: 'Faixas não podem repetir colocações. Bloqueado em torneio encerrado.',
  })
  @ZodResponse({ status: 200, description: 'Premiação salva', type: TournamentDetailDto })
  @notFound
  replacePrizeTiers(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: PutPrizeTiersDto,
  ) {
    return this.tournaments.replacePrizeTiers(user, id, dto.prizeTiers);
  }

  @Put(':id/rules')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Substitui o regulamento (admin)' })
  @ZodResponse({ status: 200, description: 'Regras salvas', type: TournamentDetailDto })
  @notFound
  replaceRules(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PutRulesDto) {
    return this.tournaments.replaceRules(user, id, dto.rules);
  }

  @Put(':id/maps')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Substitui o pool de mapas (admin)' })
  @ZodResponse({ status: 200, description: 'Pool salvo', type: TournamentDetailDto })
  @notFound
  @ApiUnprocessableEntityResponse({
    description: 'Mapa inexistente ou desativado (TOURNAMENT_MAP_UNAVAILABLE)',
    type: ErrorResponseDto,
  })
  replaceMaps(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PutMapsDto) {
    return this.tournaments.replaceMaps(user, id, dto.mapIds);
  }

  @Post(':id/status')
  @HttpCode(200)
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Muda o status (admin)',
    description:
      'draft → open → active → finished. open pode voltar a draft se não houver inscrições. ' +
      'Iniciar exige 2 times confirmados (ou 10 jogadores aprovados no MIX).',
  })
  @ZodResponse({ status: 200, description: 'Status alterado', type: TournamentDetailDto })
  @notFound
  @ApiUnprocessableEntityResponse({
    description: 'Transição inválida ou inscrições insuficientes',
    type: ErrorResponseDto,
  })
  changeStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ChangeStatusDto,
  ) {
    return this.tournaments.changeStatus(user, id, dto.status);
  }
}
