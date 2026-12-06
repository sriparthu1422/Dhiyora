import type {
  JoinLiveSessionResponse,
  LiveSessionResponse,
  LiveSessionsResponse,
  ScheduleLiveSessionRequest,
  UpdateLiveSessionRequest,
} from '@dhiyora/types';
import { scheduleLiveSessionSchema, updateLiveSessionSchema } from '@dhiyora/validation';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, SignedWebhook } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { AccountRateLimit } from '../common/rate-limits.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { LiveMedia } from './live-media.js';
import { LivePresenceService } from './live-presence.service.js';
import { LiveSessionsService } from './live-sessions.service.js';

/** S13-4: joining asks for a new room pass; 30 a minute per account is plenty. */
export const JOIN_RATE_LIMIT = { limit: 30, ttl: 60_000 };

/** Scheduling a live class for one class (the class's teacher). */
@Controller('classes/:classId/live-sessions')
export class ClassLiveSessionsController {
  constructor(private readonly sessions: LiveSessionsService) {}

  @Post()
  async schedule(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Body(new ZodValidationPipe(scheduleLiveSessionSchema)) body: ScheduleLiveSessionRequest,
    @Req() req: Request,
  ): Promise<LiveSessionResponse> {
    return {
      session: await this.sessions.schedule(auth.user, classId, body, requestContext(req)),
    };
  }
}

/** Live classes (Phases 2.2 and 2.3). Access is checked per session on the server. */
@Controller('live-sessions')
export class LiveSessionsController {
  constructor(private readonly sessions: LiveSessionsService) {}

  /** One class's sessions (`classId`), or every class the user teaches or attends. */
  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query('classId') classId?: string,
  ): Promise<LiveSessionsResponse> {
    return this.sessions.list(auth.user, typeof classId === 'string' ? classId : undefined);
  }

  @Get(':sessionId')
  async detail(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
  ): Promise<LiveSessionResponse> {
    return { session: await this.sessions.detail(auth.user, sessionId) };
  }

  @Patch(':sessionId')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Body(new ZodValidationPipe(updateLiveSessionSchema)) body: UpdateLiveSessionRequest,
    @Req() req: Request,
  ): Promise<LiveSessionResponse> {
    return {
      session: await this.sessions.update(auth.user, sessionId, body, requestContext(req)),
    };
  }

  @Post(':sessionId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Req() req: Request,
  ): Promise<LiveSessionResponse> {
    return { session: await this.sessions.cancel(auth.user, sessionId, requestContext(req)) };
  }

  @Post(':sessionId/start')
  @HttpCode(HttpStatus.OK)
  async start(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Req() req: Request,
  ): Promise<LiveSessionResponse> {
    return { session: await this.sessions.start(auth.user, sessionId, requestContext(req)) };
  }

  @Post(':sessionId/end')
  @HttpCode(HttpStatus.OK)
  async end(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Req() req: Request,
  ): Promise<LiveSessionResponse> {
    return { session: await this.sessions.end(auth.user, sessionId, requestContext(req)) };
  }

  @Post(':sessionId/join')
  @HttpCode(HttpStatus.OK)
  @AccountRateLimit(JOIN_RATE_LIMIT)
  join(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
  ): Promise<JoinLiveSessionResponse> {
    return this.sessions.join(auth.user, sessionId);
  }
}

/**
 * LiveKit's webhook (S13-5). Reachable without a session or CSRF token, but every request must
 * carry LiveKit's signature over its exact body, made with our API secret; anything else is 401.
 * Not limited per address: every event comes from the LiveKit server's one address.
 */
@Controller('live/webhook')
export class LiveWebhookController {
  private readonly logger = new Logger(LiveWebhookController.name);

  constructor(
    private readonly media: LiveMedia,
    private readonly presence: LivePresenceService,
  ) {}

  @Post()
  @SignedWebhook()
  @SkipThrottle()
  @HttpCode(HttpStatus.NO_CONTENT)
  async receive(
    @Req() req: Request,
    @Headers('authorization') authorization?: string,
  ): Promise<void> {
    const body: unknown = req.body;
    if (!this.media.enabled || typeof body !== 'string' || !authorization) {
      throw new UnauthorizedException('Invalid webhook');
    }
    let event;
    try {
      event = await this.media.readWebhook(body, authorization);
    } catch {
      throw new UnauthorizedException('Invalid webhook');
    }
    try {
      await this.presence.handle(event);
    } catch (error) {
      // Answer with an error so LiveKit sends it again.
      this.logger.error(`Could not record webhook ${event.id}: ${String(error)}`);
      throw error;
    }
  }
}
