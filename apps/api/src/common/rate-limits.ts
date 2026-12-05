import { Injectable } from '@nestjs/common';
import { Throttle, ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import type { Request } from 'express';

/**
 * Rate limits (ADR 0015).
 *
 * - `default` counts per address: the general limit on every route (RATE_LIMIT_PER_MINUTE) and the
 *   sign-in limit, which runs before anyone is signed in.
 * - `account` counts per signed-in account and applies only where a route asks for it with
 *   {@link AccountRateLimit}: joining by code, uploads, exports, account actions and so on. A whole
 *   school lab behind one address then does not share one small limit.
 */
export const ADDRESS_THROTTLER = 'default';
export const ACCOUNT_THROTTLER = 'account';

export interface RateLimit {
  limit: number;
  ttl: number;
}

/** A strict per-account limit for the route (counted after the session is checked). */
export const AccountRateLimit = (rateLimit: RateLimit) =>
  Throttle({ [ACCOUNT_THROTTLER]: rateLimit });

/** The tracker for per-account limits: the signed-in account, or the address when nobody is. */
export function accountTracker(req: Request): string {
  return req.auth ? `user:${req.auth.user.id}` : `ip:${req.ip ?? 'unknown'}`;
}

/** Runs first, before the session is checked: the per-address limits only. */
@Injectable()
export class AddressThrottlerGuard extends ThrottlerGuard {
  protected override handleRequest(request: ThrottlerRequest): Promise<boolean> {
    if (request.throttler.name !== ADDRESS_THROTTLER) return Promise.resolve(true);
    return super.handleRequest(request);
  }
}

/** Runs after the session guard: the per-account limits of routes that declare one. */
@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
  protected override handleRequest(request: ThrottlerRequest): Promise<boolean> {
    if (request.throttler.name !== ACCOUNT_THROTTLER) return Promise.resolve(true);
    const declared = this.reflector.getAllAndOverride<unknown>(
      `THROTTLER:LIMIT${ACCOUNT_THROTTLER}`,
      [request.context.getHandler(), request.context.getClass()],
    );
    if (declared === undefined) return Promise.resolve(true);
    return super.handleRequest({
      ...request,
      getTracker: (req) => accountTracker(req as Request),
    });
  }
}
