import { HttpStatus, Injectable, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { AuthenticationGuard } from '@nestjs/authentication';
import { authErrorCodes } from '@stackpos/core';
import { ApiError } from '../errors/api-error.js';

/** The answer to a request without a live session. */
export const notSignedIn = () => new ApiError(HttpStatus.UNAUTHORIZED, authErrorCodes.notSignedIn, 'Sign in first');

/** The auth package's guard, answering in the API's error shape. */
@Injectable()
export class SessionGuard extends AuthenticationGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      return await super.canActivate(context);
    } catch (error) {
      if (error instanceof UnauthorizedException) throw notSignedIn();
      throw error;
    }
  }
}
