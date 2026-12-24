import { HttpStatus } from '@nestjs/common';
import { PROTOCOL_VERSION, tillErrorCodes } from '@stackpos/core';
import { ApiError } from '../errors/api-error.js';

/** Nest's `HttpStatus` has no name for 426. */
const UPGRADE_REQUIRED = 426;

/** Accepts the current sync protocol and the one before it (spec 0008, AC-5). */
export function checkProtocol(version: number): void {
  if (version < PROTOCOL_VERSION - 1) {
    throw new ApiError(UPGRADE_REQUIRED, tillErrorCodes.upgradeRequired, 'This till needs an update');
  }
  if (version > PROTOCOL_VERSION) {
    throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.serverBehind, 'The server needs an update');
  }
}
