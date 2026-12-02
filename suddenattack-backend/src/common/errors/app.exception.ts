import { HttpException } from '@nestjs/common';
import type { ErrorDefinition } from './error-catalog';

export class AppException extends HttpException {
  readonly code: string;

  constructor(definition: ErrorDefinition, options?: { cause?: unknown }) {
    super(
      {
        statusCode: definition.statusCode,
        code: definition.code,
        message: definition.message,
      },
      definition.statusCode,
      { cause: options?.cause },
    );
    this.code = definition.code;
  }
}
