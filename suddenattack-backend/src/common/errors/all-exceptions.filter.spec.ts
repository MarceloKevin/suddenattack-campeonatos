import {
  ArgumentsHost,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import '../../config/zod-locale';
import { Prisma } from '../../generated/prisma/client';
import { AllExceptionsFilter, toErrorResponse } from './all-exceptions.filter';
import { AppException } from './app.exception';
import { Errors } from './error-catalog';

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('falha', { code, clientVersion: 'test' });

describe('toErrorResponse', () => {
  it('mantém código e mensagem de AppException', () => {
    expect(toErrorResponse(new AppException(Errors.HEALTH_CHECK_FAILED(['redis'])))).toEqual({
      statusCode: 503,
      code: 'HEALTH_CHECK_FAILED',
      message: 'Serviço indisponível: redis fora do ar.',
    });
  });

  it('converte erro de validação do nestjs-zod usando o primeiro issue', () => {
    const result = z.object({ email: z.email() }).safeParse({ email: 'invalido' });
    if (result.success) throw new Error('o schema deveria falhar');

    const body = toErrorResponse(new ZodValidationException(result.error));

    expect(body.statusCode).toBe(400);
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.message).toMatch(/^email: /);
  });

  it.each([
    [new NotFoundException('Cannot GET /x'), 404, 'NOT_FOUND'],
    [new ForbiddenException(), 403, 'FORBIDDEN'],
    [new InternalServerErrorException('detalhe interno'), 500, 'INTERNAL_ERROR'],
  ])('mapeia HttpException do Nest para o código genérico (%#)', (exception, statusCode, code) => {
    const body = toErrorResponse(exception);

    expect(body).toMatchObject({ statusCode, code });
    expect(body.message).not.toContain('Cannot GET');
  });

  it.each([
    ['P2002', 409, 'CONFLICT'],
    ['P2025', 404, 'NOT_FOUND'],
    ['P1001', 500, 'INTERNAL_ERROR'],
  ])('mapeia erro do Prisma %s', (code, statusCode, errorCode) => {
    expect(toErrorResponse(prismaError(code))).toMatchObject({ statusCode, code: errorCode });
  });

  it('mapeia erros do Fastify que trazem statusCode', () => {
    const fastifyError = Object.assign(new Error('Unsupported Media Type'), {
      statusCode: 415,
      code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE',
    });

    expect(toErrorResponse(fastifyError)).toEqual({
      ...Errors.UNSUPPORTED_MEDIA_TYPE,
    });
  });

  it('esconde detalhes de erros desconhecidos', () => {
    expect(toErrorResponse(new TypeError('x is undefined'))).toEqual({ ...Errors.INTERNAL_ERROR });
    expect(toErrorResponse('string lançada')).toEqual({ ...Errors.INTERNAL_ERROR });
  });
});

describe('AllExceptionsFilter', () => {
  const reply = jest.fn();
  const response = {};
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  const filter = new AllExceptionsFilter({
    httpAdapter: { reply },
  } as unknown as HttpAdapterHost);

  beforeEach(() => {
    reply.mockReset();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('responde com o corpo e o status do erro', () => {
    filter.catch(new AppException(Errors.FORBIDDEN), host);

    expect(reply).toHaveBeenCalledWith(response, { ...Errors.FORBIDDEN }, 403);
    expect(Logger.prototype.error).not.toHaveBeenCalled();
  });

  it('registra no log apenas erros 5xx', () => {
    const error = new Error('boom');

    filter.catch(error, host);

    expect(reply).toHaveBeenCalledWith(response, { ...Errors.INTERNAL_ERROR }, 500);
    expect(Logger.prototype.error).toHaveBeenCalledWith(error);
  });
});
