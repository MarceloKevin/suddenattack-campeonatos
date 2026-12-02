import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../../common/auth/decorators';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { HealthResponseDto, type HealthResponse } from './dto/health-response.dto';
import { HealthService } from './health.service';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'Verifica se a API, o PostgreSQL, o Redis e o bucket S3 estão respondendo',
  })
  @ZodResponse({
    status: 200,
    description: 'Todas as dependências estão de pé',
    type: HealthResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'PostgreSQL, Redis ou S3 fora do ar (code HEALTH_CHECK_FAILED)',
    type: ErrorResponseDto,
  })
  check(): Promise<HealthResponse> {
    return this.healthService.check();
  }
}
