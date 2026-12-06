import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Request } from 'express';

export const IS_PUBLIC_KEY = 'dhiyora:isPublic';

/** Marks a route as reachable without a session. Every other route requires one. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Injects the authenticated context set by the SessionGuard. */
export const CurrentAuth = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const auth = ctx.switchToHttp().getRequest<Request>().auth;
  if (!auth) {
    throw new Error('CurrentAuth used on a route without an authenticated session');
  }
  return auth;
});

export const CSRF_EXEMPT_KEY = 'dhiyora:csrfExempt';

/**
 * A server-to-server webhook (Sprint 13: LiveKit). No browser session and no CSRF token: the
 * handler must check the request's signature itself and refuse anything unsigned. The route
 * sweep test lists every route that uses this.
 */
export const SignedWebhook = () =>
  applyDecorators(SetMetadata(IS_PUBLIC_KEY, true), SetMetadata(CSRF_EXEMPT_KEY, true));
