import type { CsrfResponse, LoginResponse, MeResponse } from '@dhiyora/types';
import { CSRF_COOKIE, SESSION_COOKIE } from '@dhiyora/types';
import { googleLoginRequestSchema } from '@dhiyora/validation';
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Env } from '../config/env.js';
import { AuthService } from './auth.service.js';
import type { AuthContext } from './auth.types.js';
import { clearSessionCookie, readCookie, setCsrfCookie, setSessionCookie } from './cookies.js';
import { CurrentAuth, Public } from './decorators.js';
import { GoogleIdentityVerifier } from './google-identity.verifier.js';
import { SessionService } from './session.service.js';
import { generateToken, isWellFormedToken } from './tokens.js';
import { requestContext } from './request-context.js';

/** Sign-in attempts allowed per client IP per minute. */
export const LOGIN_RATE_LIMIT = { limit: 10, ttl: 60_000 };

@Controller('auth')
export class AuthController {
  private readonly production: boolean;

  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly googleVerifier: GoogleIdentityVerifier,
    config: ConfigService<Env, true>,
  ) {
    this.production = config.get('NODE_ENV', { infer: true }) === 'production';
  }

  /** GET /api/auth/csrf — issues (or re-issues) the CSRF token used for state-changing requests. */
  @Public()
  @Get('csrf')
  csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response): CsrfResponse {
    const existing = readCookie(req, CSRF_COOKIE);
    const csrfToken = isWellFormedToken(existing) ? existing : generateToken();
    setCsrfCookie(res, csrfToken, this.production);
    return { csrfToken };
  }

  /** POST /api/auth/google — exchanges a Google ID token for a Dhiyora session cookie. */
  @Public()
  @Throttle({ default: LOGIN_RATE_LIMIT })
  @Post('google')
  @HttpCode(HttpStatus.OK)
  async google(
    @Body(new ZodValidationPipe(googleLoginRequestSchema)) body: { credential: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const identity = await this.googleVerifier.verify(body.credential);
    const result = await this.auth.signInWithGoogle(identity, requestContext(req));
    // Signing in again in the same browser ends the session that browser had (only after success).
    await this.sessions.revokeByToken(readCookie(req, SESSION_COOKIE));
    setSessionCookie(res, result.token, result.expiresAt, this.production);
    return { user: result.user };
  }

  /** GET /api/auth/me — the signed-in user. */
  @Get('me')
  me(@CurrentAuth() auth: AuthContext): MeResponse {
    return { user: auth.user };
  }

  /** POST /api/auth/logout — revokes the current session and clears the cookie. */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessions.revoke(auth.sessionId);
    clearSessionCookie(res, this.production);
  }
}
