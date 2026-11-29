import type { Request } from 'express';
import type { RequestContext } from './auth.types.js';

/** Client IP (honours the trusted local proxy, see setupApp) and user agent of a request. */
export function requestContext(req: Request): RequestContext {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  };
}
