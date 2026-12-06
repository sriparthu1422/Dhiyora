import { CSRF_COOKIE, CSRF_HEADER } from '@dhiyora/types';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Env } from '../config/env.js';
import { readCookie } from './cookies.js';
import { CSRF_EXEMPT_KEY } from './decorators.js';
import { isWellFormedToken, safeEqual } from './tokens.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for every state-changing request (in addition to SameSite cookies):
 * 1. If the browser sends an Origin header, it must be the Dhiyora web origin.
 * 2. The X-CSRF-Token header must match the CSRF cookie (double-submit token).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly webOrigin: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly reflector: Reflector,
  ) {
    this.webOrigin = new URL(config.get('WEB_ORIGIN', { infer: true })).origin;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    // Signed server-to-server webhooks only (@SignedWebhook); they check their own signature.
    const exempt = this.reflector.getAllAndOverride<boolean | undefined>(CSRF_EXEMPT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (exempt === true) return true;

    const origin = req.headers.origin;
    if (origin !== undefined && origin !== this.webOrigin) {
      throw new ForbiddenException('Cross-origin request rejected');
    }

    const cookie = readCookie(req, CSRF_COOKIE);
    const header = req.headers[CSRF_HEADER];
    if (!isWellFormedToken(cookie) || typeof header !== 'string' || !safeEqual(header, cookie)) {
      throw new ForbiddenException('Invalid or missing CSRF token');
    }
    return true;
  }
}
