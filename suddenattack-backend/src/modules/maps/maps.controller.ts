import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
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
  CreateMapDto,
  GameMapDto,
  GameMapListDto,
  ListMapsQueryDto,
  UpdateMapDto,
} from './dto/map.dto';
import { MapsService } from './maps.service';

const notFound = ApiNotFoundResponse({
  description: 'Mapa não encontrado (MAP_NOT_FOUND)',
  type: ErrorResponseDto,
});
const nameTaken = ApiConflictResponse({
  description: 'Nome já usado, comparando sem maiúsculas, espaços, "_" e "-" (MAP_NAME_TAKEN)',
  type: ErrorResponseDto,
});
const badImage = ApiUnprocessableEntityResponse({
  description: 'Imagem não é upload próprio kind=map_image (UPLOAD_INVALID / UPLOAD_NOT_SENT)',
  type: ErrorResponseDto,
});

@ApiTags('maps')
@Controller('maps')
export class MapsController {
  constructor(private readonly maps: MapsService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Catálogo de mapas ativos, em ordem alfabética',
    description: 'Admins podem passar ?includeInactive=true para ver também os desativados.',
  })
  @ZodResponse({ status: 200, description: 'Mapas', type: GameMapListDto })
  async list(@Query() query: ListMapsQueryDto, @OptionalUser() viewer?: AuthUser) {
    return { items: await this.maps.list(query.includeInactive, viewer) };
  }

  @Post()
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Cadastra um mapa (admin)' })
  @ZodResponse({ status: 201, description: 'Mapa criado', type: GameMapDto })
  @nameTaken
  @badImage
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateMapDto) {
    return this.maps.create(user, dto);
  }

  @Patch(':id')
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({ summary: 'Renomeia, troca a imagem ou reativa um mapa (admin)' })
  @ZodResponse({ status: 200, description: 'Mapa atualizado', type: GameMapDto })
  @notFound
  @nameTaken
  @badImage
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateMapDto) {
    return this.maps.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiAuth()
  @MinUserType('admin')
  @ApiOperation({
    summary: 'Desativa um mapa (admin)',
    description:
      'Soft delete (active=false): sai do catálogo público, mas continua nas partidas e pools ' +
      'existentes. Reative com PATCH { active: true }.',
  })
  @ApiNoContentResponse({ description: 'Mapa desativado' })
  @notFound
  async deactivate(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.maps.deactivate(user, id);
  }
}
