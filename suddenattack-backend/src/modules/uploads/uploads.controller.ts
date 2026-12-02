import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth-user';
import { ApiAuth, CurrentUser } from '../../common/auth/decorators';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { PresignedUploadDto, PresignUploadDto } from './dto/upload.dto';
import { UploadsService } from './uploads.service';

@ApiTags('uploads')
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('presign')
  @ApiAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Gera uma URL pré-assinada para enviar uma imagem',
    description:
      'Fluxo: presign → PUT do arquivo em uploadUrl (com os headers devolvidos) → enviar ' +
      'publicUrl ao endpoint do recurso (ex.: PATCH /users/me { avatarUrl }). Aceita PNG, JPEG e ' +
      'WebP; limite por kind: avatar e team_logo 2 MB; banners e map_image 5 MB; feed_image, ' +
      'match_evidence e report_evidence 8 MB. Uploads não usados em 24 h são apagados.',
  })
  @ZodResponse({ status: 201, description: 'URL de envio gerada', type: PresignedUploadDto })
  @ApiBadRequestResponse({
    description: 'Tipo de arquivo ou tamanho inválido',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({ description: 'Muitas requisições', type: ErrorResponseDto })
  presign(@CurrentUser() user: AuthUser, @Body() dto: PresignUploadDto) {
    return this.uploads.presign(user, dto);
  }
}
