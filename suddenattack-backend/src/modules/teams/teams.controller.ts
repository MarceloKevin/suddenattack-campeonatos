import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth-user';
import { ApiAuth, CurrentUser, OptionalUser, Public } from '../../common/auth/decorators';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { PaginationQueryDto } from '../users/dto/user.dto';
import {
  CreateTeamDto,
  InviteDto,
  JoinRequestDto,
  JoinRequestListDto,
  MyInviteListDto,
  RemoveMemberDto,
  SearchTeamsQueryDto,
  TeamDetailDto,
  TeamMatchPageDto,
  TeamSummaryPageDto,
  TransferCaptainDto,
  UpdateRosterSlotDto,
  UpdateTeamDto,
} from './dto/team.dto';
import { TeamMembershipService } from './team-membership.service';
import { TeamsService } from './teams.service';

const errors = {
  notFound: ApiNotFoundResponse({ description: 'Time não encontrado', type: ErrorResponseDto }),
  captainOnly: ApiForbiddenResponse({
    description: 'Só o capitão (TEAM_CAPTAIN_REQUIRED)',
    type: ErrorResponseDto,
  }),
  conflict: (description: string) => ApiConflictResponse({ description, type: ErrorResponseDto }),
  rule: (description: string) =>
    ApiUnprocessableEntityResponse({ description, type: ErrorResponseDto }),
};

@ApiTags('teams')
@Controller('teams')
export class TeamsController {
  constructor(
    private readonly teams: TeamsService,
    private readonly membership: TeamMembershipService,
  ) {}

  @Post()
  @ApiAuth()
  @ApiOperation({ summary: 'Cria um time; quem cria vira capitão, na Lineup' })
  @ZodResponse({ status: 201, description: 'Time criado', type: TeamDetailDto })
  @errors.conflict('Já tem time, ou nome/TAG em uso (TEAM_ALREADY_IN_TEAM, TEAM_TAG_TAKEN…)')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTeamDto) {
    return this.teams.create(user, dto);
  }

  @Public()
  @Get()
  @ApiOperation({ summary: 'Lista/busca times por nome, TAG ou capitão (paginada)' })
  @ZodResponse({ status: 200, description: 'Página de times', type: TeamSummaryPageDto })
  search(@Query() query: SearchTeamsQueryDto) {
    return this.teams.search(query);
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Time com membros, ex-membros, histórico e estatísticas',
    description: 'Convites pendentes e motivos de remoção só aparecem para o capitão.',
  })
  @ZodResponse({ status: 200, description: 'Time', type: TeamDetailDto })
  @errors.notFound
  get(@Param('id') id: string, @OptionalUser() viewer?: AuthUser) {
    return this.teams.getDetail(id, viewer?.id);
  }

  @Patch(':id')
  @ApiAuth()
  @ApiOperation({
    summary: 'Edita nome, TAG, descrição, logo, banner e redes (capitão)',
    description: 'logoUrl/bannerUrl: publicUrl de upload próprio (kind team_logo/team_banner).',
  })
  @ZodResponse({ status: 200, description: 'Time atualizado', type: TeamDetailDto })
  @errors.captainOnly
  @errors.conflict('Nome ou TAG em uso')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateTeamDto) {
    return this.teams.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiAuth()
  @ApiOperation({
    summary: 'Exclui o time (capitão ou admin)',
    description:
      'Soft delete. Remove as inscrições em torneios ainda não iniciados e bloqueia se o time ' +
      'estiver em torneio em andamento (TEAM_IN_ACTIVE_TOURNAMENT).',
  })
  @ApiNoContentResponse({ description: 'Time excluído' })
  @errors.captainOnly
  @errors.conflict('Time em torneio em andamento')
  async delete(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.teams.delete(user, id);
  }

  @Public()
  @Get(':id/matches')
  @ApiOperation({ summary: 'Partidas do time em todos os torneios (paginada)' })
  @ZodResponse({ status: 200, description: 'Página de partidas', type: TeamMatchPageDto })
  @errors.notFound
  matches(@Param('id') id: string, @Query() query: PaginationQueryDto) {
    return this.teams.listMatches(id, query);
  }

  @Post(':id/invites')
  @ApiAuth()
  @ApiOperation({ summary: 'Convida um jogador pelo nickname (capitão)' })
  @ZodResponse({ status: 201, description: 'Convite enviado; devolve o time', type: TeamDetailDto })
  @errors.captainOnly
  @errors.conflict('Jogador já no time, em outro time ou com convite pendente')
  @errors.rule('Time cheio (TEAM_FULL)')
  invite(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: InviteDto) {
    return this.membership.invite(user, id, dto.nickname);
  }

  @Delete(':id/invites/:inviteId')
  @HttpCode(204)
  @ApiAuth()
  @ApiOperation({ summary: 'Cancela um convite pendente (capitão)' })
  @ApiNoContentResponse({ description: 'Convite cancelado' })
  @errors.captainOnly
  async cancelInvite(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('inviteId') inviteId: string,
  ): Promise<void> {
    await this.membership.cancelInvite(user, id, inviteId);
  }

  @Post(':id/join-requests')
  @ApiAuth()
  @ApiOperation({ summary: 'Pede para entrar no time (o capitão aceita ou recusa)' })
  @ZodResponse({ status: 201, description: 'Pedido enviado', type: JoinRequestDto })
  @errors.conflict(
    'Já tem time ou já pediu (TEAM_ALREADY_IN_TEAM / TEAM_JOIN_REQUEST_ALREADY_PENDING)',
  )
  requestJoin(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.membership.requestJoin(user, id);
  }

  @Get(':id/join-requests')
  @ApiAuth()
  @ApiOperation({ summary: 'Pedidos de entrada pendentes (capitão)' })
  @ZodResponse({ status: 200, description: 'Pedidos pendentes', type: JoinRequestListDto })
  @errors.captainOnly
  async joinRequests(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return { items: await this.membership.listJoinRequests(user, id) };
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  @ApiAuth()
  @ApiOperation({ summary: 'Remove um jogador do time, com motivo opcional (capitão)' })
  @ApiNoContentResponse({ description: 'Jogador removido (vira ex-membro)' })
  @errors.captainOnly
  @errors.rule('O capitão não pode ser removido (TEAM_CAPTAIN_CANNOT_BE_REMOVED)')
  async removeMember(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: RemoveMemberDto,
  ): Promise<void> {
    await this.teams.removeMember(user, id, userId, dto.reason);
  }

  @Patch(':id/members/:userId')
  @ApiAuth()
  @ApiOperation({
    summary: 'Move o jogador entre Lineup, Reserva e Fora (capitão)',
    description: 'Lineup ≤ 5, Reserva ≤ 2, Lineup + Reserva ≤ 7.',
  })
  @ZodResponse({ status: 200, description: 'Elenco atualizado', type: TeamDetailDto })
  @errors.captainOnly
  @errors.rule(
    'Limite da escalação (ROSTER_LINEUP_FULL, ROSTER_RESERVES_FULL, ROSTER_OFFICIAL_FULL)',
  )
  updateMember(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateRosterSlotDto,
  ) {
    return this.teams.updateRosterSlot(user, id, userId, dto.rosterSlot);
  }

  @Post(':id/leave')
  @HttpCode(204)
  @ApiAuth()
  @ApiOperation({ summary: 'Sai do time (o capitão precisa transferir a capitania antes)' })
  @ApiNoContentResponse({ description: 'Saiu do time' })
  @errors.rule('Capitão sem transferir ou não é membro (TEAM_CAPTAIN_MUST_TRANSFER)')
  async leave(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.teams.leave(user, id);
  }

  @Post(':id/transfer-captain')
  @HttpCode(200)
  @ApiAuth()
  @ApiOperation({ summary: 'Transfere a capitania para outro membro (capitão)' })
  @ZodResponse({ status: 200, description: 'Capitania transferida', type: TeamDetailDto })
  @errors.captainOnly
  transferCaptain(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: TransferCaptainDto,
  ) {
    return this.teams.transferCaptain(user, id, dto.userId);
  }
}

@ApiTags('teams')
@Controller('users/me/invites')
export class MyInvitesController {
  constructor(private readonly membership: TeamMembershipService) {}

  @Get()
  @ApiAuth()
  @ApiOperation({ summary: 'Convites de time pendentes do usuário logado' })
  @ZodResponse({ status: 200, description: 'Convites pendentes', type: MyInviteListDto })
  async list(@CurrentUser() user: AuthUser) {
    return { items: await this.membership.myInvites(user.id) };
  }
}

@ApiTags('teams')
@Controller('invites')
export class InvitesController {
  constructor(private readonly membership: TeamMembershipService) {}

  @Post(':id/accept')
  @HttpCode(200)
  @ApiAuth()
  @ApiOperation({ summary: 'Aceita o convite e entra no time (fora da escalação)' })
  @ZodResponse({ status: 200, description: 'Entrou no time', type: TeamDetailDto })
  @errors.conflict('Já está em um time (TEAM_ALREADY_IN_TEAM)')
  @errors.rule('Time cheio (TEAM_FULL)')
  accept(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.membership.acceptInvite(user, id);
  }

  @Post(':id/decline')
  @HttpCode(204)
  @ApiAuth()
  @ApiOperation({ summary: 'Recusa o convite' })
  @ApiNoContentResponse({ description: 'Convite recusado' })
  async decline(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.membership.declineInvite(user, id);
  }
}

@ApiTags('teams')
@Controller('join-requests')
export class JoinRequestsController {
  constructor(private readonly membership: TeamMembershipService) {}

  @Post(':id/accept')
  @HttpCode(200)
  @ApiAuth()
  @ApiOperation({ summary: 'Aceita o pedido de entrada (capitão)' })
  @ZodResponse({ status: 200, description: 'Jogador entrou no time', type: TeamDetailDto })
  @errors.captainOnly
  @errors.rule('Time cheio (TEAM_FULL)')
  accept(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.membership.acceptJoinRequest(user, id);
  }

  @Post(':id/decline')
  @HttpCode(204)
  @ApiAuth()
  @ApiOperation({ summary: 'Recusa o pedido de entrada (capitão)' })
  @ApiNoContentResponse({ description: 'Pedido recusado' })
  @errors.captainOnly
  async decline(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.membership.declineJoinRequest(user, id);
  }
}
