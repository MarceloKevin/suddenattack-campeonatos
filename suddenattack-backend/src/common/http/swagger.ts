import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { DOCS_JSON_PATH, DOCS_PATH } from './api-prefix';

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Sudden Attack — API de campeonatos')
    .setDescription(
      'API REST da plataforma de campeonatos de Sudden Attack. ' +
        'Erros seguem sempre o formato { statusCode, code, message }.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('sa_refresh')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(DOCS_PATH, app, cleanupOpenApiDoc(document), {
    jsonDocumentUrl: DOCS_JSON_PATH,
  });
}
