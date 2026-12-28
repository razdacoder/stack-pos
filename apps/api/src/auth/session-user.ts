import type { UserId } from '@stackpos/core';

/** The person a session belongs to, read together with the session. */
export interface SessionUser {
  readonly id: UserId;
  readonly name: string;
  readonly roleKey: string;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: SessionUser;
    sessionExtra: { user: SessionUser };
  }
}
