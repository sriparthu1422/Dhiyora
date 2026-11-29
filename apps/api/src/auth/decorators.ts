import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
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
