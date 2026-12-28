import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { Public as SkipSession } from '@nestjs/authentication';
import type { Actor } from '@stackpos/core';
import { TillGuard } from '../tills/till-guard.js';

/** Route metadata key for who may use a route. Every route has one, or `PermissionGuard` refuses it. */
export const ACCESS_METADATA = 'stackpos:access';

/** Who may use a route (spec 0009, API surface). */
export type Access =
  { readonly kind: 'public' | 'till' | 'signed_in' } | { readonly kind: 'permission'; readonly key: string };

const mark = (access: Access) => SetMetadata(ACCESS_METADATA, access);

/** Anyone may call it. The route sweep test lists every public route by name. */
export const Public = () => applyDecorators(SkipSession(), mark({ kind: 'public' }));

/** Only a paired till, by its device token. One mark, so a till route can never skip the session without `TillGuard`. */
export const TillRoute = () => applyDecorators(SkipSession(), mark({ kind: 'till' }), UseGuards(TillGuard));

/** Anyone signed in to the dashboard. */
export const SignedIn = () => mark({ kind: 'signed_in' });

/** Someone signed in whose role holds this permission now. */
export const RequirePermission = (key: string) => mark({ kind: 'permission', key });

declare module 'fastify' {
  interface FastifyRequest {
    /** Who is signed in and what they may do, set by `PermissionGuard`. */
    actor?: Actor;
  }
}
