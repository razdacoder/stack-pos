import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * The API's one typed error: an HTTP status, a machine readable snake_case `code`, a message and
 * optional details. The global filter turns it into the shared `{ error: { code, message, details } }`
 * body (`ErrorResponse` in packages/core).
 */
export class ApiError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message, status);
  }
}
