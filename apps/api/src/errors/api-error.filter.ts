import { Catch, HttpException, HttpStatus, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { errorCodeSchema, type ErrorResponse } from '@stackpos/core';
import { ApiError } from './api-error.js';

/** Codes for Nest's own HTTP exceptions (validation pipes, unknown routes, guards). */
const codeForStatus: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'bad_request',
  [HttpStatus.UNAUTHORIZED]: 'unauthorized',
  [HttpStatus.FORBIDDEN]: 'forbidden',
  [HttpStatus.NOT_FOUND]: 'not_found',
  [HttpStatus.METHOD_NOT_ALLOWED]: 'method_not_allowed',
  [HttpStatus.CONFLICT]: 'conflict',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'payload_too_large',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'unsupported_media_type',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'unprocessable_entity',
  [HttpStatus.TOO_MANY_REQUESTS]: 'too_many_requests',
};

function messageOf(exception: HttpException): string {
  const body = exception.getResponse();
  if (typeof body === 'string') return body;
  const message: unknown = Reflect.get(body, 'message');
  if (Array.isArray(message)) return message.map(String).join('; ');
  return typeof message === 'string' ? message : exception.message;
}

function errorBody(code: string, message: string, details?: unknown): ErrorResponse {
  return { error: { code: errorCodeSchema.parse(code), message, ...(details === undefined ? {} : { details }) } };
}

/** Answers every error with the API's one JSON error shape. */
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.adapterHost;
    const reply: unknown = host.switchToHttp().getResponse();
    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ErrorResponse;
    if (exception instanceof ApiError) {
      status = exception.getStatus();
      body = errorBody(exception.code, exception.message, exception.details);
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      body = errorBody(codeForStatus[status] ?? 'http_error', messageOf(exception));
    } else {
      this.logger.error(exception);
      body = errorBody('internal_error', 'Internal server error');
    }
    httpAdapter.reply(reply, body, status);
  }
}
