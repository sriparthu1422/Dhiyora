import type { LoginResponse, TestLoginRequest } from '@dhiyora/types';
import { SESSION_COOKIE } from '@dhiyora/types';
import { testLoginRequestSchema } from '@dhiyora/validation';
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Env } from '../config/env.js';
import { AuthService } from './auth.service.js';
import { readCookie, setSessionCookie } from './cookies.js';
import { Public } from './decorators.js';
import { requestContext } from './request-context.js';
import { SessionService } from './session.service.js';

/**
 * POST /api/auth/test-login — automated end-to-end tests only.
 * Responds 404 unless AUTH_TEST_MODE=true; the API refuses to start with AUTH_TEST_MODE in production.
 * Still requires a valid CSRF token like every other state-changing request.
 */
@Controller('auth')
export class TestAuthController {
  private readonly enabled: boolean;

  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    config: ConfigService<Env, true>,
  ) {
    this.enabled =
      config.get('AUTH_TEST_MODE', { infer: true }) &&
      config.get('NODE_ENV', { infer: true }) !== 'production';
  }

  @Public()
  @SkipThrottle()
  @Post('test-login')
  @HttpCode(HttpStatus.OK)
  async testLogin(
    @Body(new ZodValidationPipe(testLoginRequestSchema)) body: TestLoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    if (!this.enabled) {
      throw new NotFoundException();
    }
    const result = await this.auth.signInForTest(body, requestContext(req));
    await this.sessions.revokeByToken(readCookie(req, SESSION_COOKIE));
    setSessionCookie(res, result.token, result.expiresAt, false);
    return { user: result.user };
  }
}
