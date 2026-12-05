import { SESSION_COOKIE } from '@dhiyora/types';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Env } from '../config/env.js';
import { clearSessionCookie, readCookie } from './cookies.js';
import { IS_PUBLIC_KEY } from './decorators.js';
import { SessionService } from './session.service.js';

/**
 * Global guard: every route requires a valid session unless marked @Public().
 * The session is validated against the database on every request (revocation is immediate).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  private readonly production: boolean;

  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    config: ConfigService<Env, true>,
  ) {
    this.production = config.get('NODE_ENV', { infer: true }) === 'production';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const token = readCookie(req, SESSION_COOKIE);
    if (!token) {
      throw new UnauthorizedException('Sign in required');
    }

    const auth = await this.sessions.validate(token);
    if (!auth) {
      clearSessionCookie(http.getResponse<Response>(), this.production);
      throw new UnauthorizedException('Your session has expired. Please sign in again.');
    }
    if (auth.user.status === 'SUSPENDED') {
      // A suspended account loses access immediately, even with a session that has not expired.
      await this.sessions.revoke(auth.sessionId);
      clearSessionCookie(http.getResponse<Response>(), this.production);
      throw new ForbiddenException('Your account is suspended. Contact your administrator.');
    }
    req.auth = auth;
    return true;
  }
}
