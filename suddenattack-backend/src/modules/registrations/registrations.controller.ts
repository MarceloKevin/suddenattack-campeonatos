import { Body, Controller, Delete, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth-user';
import { ApiAuth, CurrentUser, MinUserType } from '../../common/auth/decorators';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import {
  MixDrawResultDto,
  PlayerEntryDto,
  RegisterTeamEntryDto,
  TeamEntryDto,
  UpdatePlayerEntryDto,
  UpdateTeamEntryDto,
} from './dto/registration.dto';
import { MixEntriesService } from './mix-entries.service';
import { TeamEntriesService } from './team-entries.service';

const notFound = ApiNotFoundResponse({
  description: 'Torneio ou inscrição não encontrados',
  type: ErrorResponseDto,
});
const rule = (description: string) =>
  ApiUnprocessableEntityResponse({ description, type: ErrorResponseDto });

@ApiTags('registrations')
@ApiAuth()
@Controller('tournaments/:id')
export class RegistrationsController {
  constructor(
    private readonly teamEntries: TeamEntriesService,
    private readonly mixEntries: MixEntriesService,
  ) {}

  @Post('team-entries')
  @ApiOperation({
    summary: 'Inscreve o time do capitão (ou atualiza a escalação)',
    description:
      'Exatamente 5 titulares e até 2 reservas, todos membros ativos do time. Torneio aberto e ' +
      'não MIX. Nasce sem confirmação; 201 ao inscrever, 200 ao atualizar a escalação.',
  })
  @ZodResponse({ status: 201, description: 'Time inscrito', type: TeamEntryDto })
  @ApiOkResponse({ description: 'Escalação atualizada', type: TeamEntryDto })
  @ApiForbiddenResponse({
    description: 'Só o capitão (TEAM_CAPTAIN_REQUIRED)',
    type: ErrorResponseDto,
  })
  @notFound
  @ApiConflictResponse({
    description: 'Jogador já escalado por outro time (REGISTRATION_PLAYER_IN_OTHER_ENTRY)',
    type: ErrorResponseDto,
  })
  @rule('Inscrições fechadas, torneio MIX, escalação inválida ou limite de times')
  async registerTeam(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RegisterTeamEntryDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { entry, created } = await this.teamEntries.register(user, id, dto);
    if (!created) reply.status(200);
    return entry;
  }

  @Delete('team-entries/mine')
  @HttpCode(204)
  @ApiOperation({ summary: 'Capitão retira a inscrição do time (antes da confirmação)' })
  @ApiNoContentResponse({ description: 'Inscrição retirada' })
  @notFound
  @rule('Inscrição já confirmada ou inscrições fechadas')
  async withdrawTeam(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.teamEntries.withdraw(user, id);
  }

  @Patch('team-entries/:entryId')
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Confirma/desconfirma um time e define a seed (admin)',
    description: 'Confirmar respeita maxTeams. Só antes do início do torneio.',
  })
  @ZodResponse({ status: 200, description: 'Inscrição atualizada', type: TeamEntryDto })
  @notFound
  @ApiConflictResponse({
    description: 'Torneio iniciado, seed em uso ou time já na tabela gerada',
    type: ErrorResponseDto,
  })
  @rule('Limite de times atingido ou time sorteado do MIX')
  updateTeamEntry(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('entryId') entryId: string,
    @Body() dto: UpdateTeamEntryDto,
  ) {
    return this.teamEntries.update(user, id, entryId, dto);
  }

  @Post('player-entries')
  @ApiOperation({ summary: 'Inscreve o usuário no MIX (aguarda aprovação do admin)' })
  @ZodResponse({ status: 201, description: 'Inscrição enviada', type: PlayerEntryDto })
  @notFound
  @ApiConflictResponse({
    description: 'Já inscrito (MIX_ALREADY_REGISTERED)',
    type: ErrorResponseDto,
  })
  @rule('Torneio não MIX, inscrições fechadas ou limite de jogadores')
  registerPlayer(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.mixEntries.register(user, id);
  }

  @Delete('player-entries/mine')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sai do MIX (bloqueado depois de ser sorteado para um time)' })
  @ApiNoContentResponse({ description: 'Inscrição cancelada' })
  @notFound
  @rule('Times já sorteados (MIX_ALREADY_DRAWN)')
  async cancelPlayer(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.mixEntries.cancel(user, id);
  }

  @Patch('player-entries/:userId')
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Aprova ou desaprova um jogador do MIX (admin)',
    description:
      'Aprovar respeita o limite do MIX (maxPlayers). Desaprovar tira o jogador do time sorteado.',
  })
  @ZodResponse({ status: 200, description: 'Inscrição atualizada', type: PlayerEntryDto })
  @notFound
  @rule('Limite de aprovados (MIX_APPROVED_LIMIT)')
  updatePlayerEntry(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: UpdatePlayerEntryDto,
  ) {
    return this.mixEntries.update(user, id, userId, dto.confirmed);
  }

  @Post('mix/draw')
  @HttpCode(200)
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Sorteia os times do MIX (admin)',
    description:
      'Times de 5 entre os aprovados (mínimo 10); o resto fica de fora. Substitui o sorteio ' +
      'anterior e apaga a chave ainda não jogada. A semente (CSPRNG) fica no AuditLog.',
  })
  @ZodResponse({ status: 200, description: 'Times sorteados', type: MixDrawResultDto })
  @notFound
  @ApiConflictResponse({ description: 'Chave com partidas jogadas', type: ErrorResponseDto })
  @rule('Menos de 10 aprovados ou torneio não MIX')
  drawMix(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.mixEntries.draw(user, id);
  }
}
