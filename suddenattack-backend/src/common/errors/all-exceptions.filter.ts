import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ZodSerializationException, ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { AppException } from './app.exception';
import { Errors, genericErrorForStatus, type ErrorDefinition } from './error-catalog';
import type { ErrorResponse } from './error-response.dto';

const toBody = ({ statusCode, code, message }: ErrorDefinition): ErrorResponse => ({
  statusCode,
  code,
  message,
});

function validationError(error: unknown): ErrorResponse {
  const issue = error instanceof z.ZodError ? error.issues[0] : undefined;
  if (!issue) return toBody(Errors.VALIDATION_ERROR);
  const path = issue.path.map(String).join('.');
  return toBody({
    ...Errors.VALIDATION_ERROR,
    message: path ? `${path}: ${issue.message}` : issue.message,
  });
}

function prismaError(error: Prisma.PrismaClientKnownRequestError): ErrorResponse {
  switch (error.code) {
    case 'P2002':
      return toBody(Errors.CONFLICT);
    case 'P2025':
      return toBody(Errors.NOT_FOUND);
    default:
      return toBody(Errors.INTERNAL_ERROR);
  }
}

/** Erros lançados pelo próprio Fastify (parse do body, content-type, tamanho) trazem `statusCode`. */
function hasStatusCode(error: unknown): error is Error & { statusCode: number } {
  return (
    error instanceof Error &&
    'statusCode' in error &&
    typeof error.statusCode === 'number' &&
    error.statusCode >= 400 &&
    error.statusCode <= 599
  );
}

/** Converte qualquer exceção no formato único `{ statusCode, code, message }` (AGENTS.md §4). */
export function toErrorResponse(exception: unknown): ErrorResponse {
  if (exception instanceof AppException) {
    return exception.getResponse() as ErrorResponse;
  }
  if (exception instanceof ZodValidationException) {
    return validationError(exception.getZodError());
  }
  if (exception instanceof ZodSerializationException) {
    return toBody(Errors.INTERNAL_ERROR);
  }
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    return prismaError(exception);
  }
  if (exception instanceof HttpException) {
    return toBody(genericErrorForStatus(exception.getStatus()));
  }
  if (hasStatusCode(exception)) {
    return toBody(genericErrorForStatus(exception.statusCode));
  }
  return toBody(Errors.INTERNAL_ERROR);
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const body = toErrorResponse(exception);

    if (body.statusCode >= 500) {
      this.logger.error(exception);
    }

    const response: unknown = host.switchToHttp().getResponse();
    this.adapterHost.httpAdapter.reply(response, body, body.statusCode);
  }
}
