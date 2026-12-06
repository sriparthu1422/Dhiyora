import type {
  LiveControlsResponse,
  LiveMyControlsResponse,
  LiveStudentControlsResponse,
  MuteEveryoneResponse,
  MuteParticipantRequest,
  RaiseHandRequest,
  UpdateStudentAccessRequest,
} from '@dhiyora/types';
import {
  muteParticipantSchema,
  raiseHandSchema,
  updateStudentAccessSchema,
} from '@dhiyora/validation';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { AccountRateLimit } from '../common/rate-limits.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  CONTROL_RATE_LIMIT,
  HAND_RATE_LIMIT,
  LiveControlsService,
} from './live-controls.service.js';

/** Classroom controls of one live session (Sprint 16, ADR 0019). Signed in and CSRF-checked. */
@Controller('live-sessions/:sessionId')
export class LiveControlsController {
  constructor(private readonly controls: LiveControlsService) {}

  @Get('controls')
  read(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
  ): Promise<LiveControlsResponse> {
    return this.controls.controls(auth.user, sessionId);
  }

  /** A student raises or lowers their own hand (LIVE-08). */
  @Put('hand')
  @AccountRateLimit(HAND_RATE_LIMIT)
  async hand(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Body(new ZodValidationPipe(raiseHandSchema)) body: RaiseHandRequest,
  ): Promise<LiveMyControlsResponse> {
    return { me: await this.controls.raiseHand(auth.user, sessionId, body.raised) };
  }

  @Delete('participants/:userId/hand')
  @AccountRateLimit(CONTROL_RATE_LIMIT)
  async lowerHand(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('userId') userId: string,
  ): Promise<LiveStudentControlsResponse> {
    return { student: await this.controls.lowerHand(auth.user, sessionId, userId) };
  }

  /** The teacher turns off a student's microphone or camera (LIVE-09). */
  @Post('participants/:userId/mute')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AccountRateLimit(CONTROL_RATE_LIMIT)
  mute(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(muteParticipantSchema)) body: MuteParticipantRequest,
  ): Promise<void> {
    return this.controls.mute(auth.user, sessionId, userId, body.source);
  }

  @Post('mute-all')
  @AccountRateLimit(CONTROL_RATE_LIMIT)
  async muteAll(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
  ): Promise<MuteEveryoneResponse> {
    return { muted: await this.controls.muteEveryone(auth.user, sessionId) };
  }

  /** What a student may use: microphone, camera, screen sharing and chat. */
  @Patch('participants/:userId')
  @AccountRateLimit(CONTROL_RATE_LIMIT)
  async access(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(updateStudentAccessSchema)) body: UpdateStudentAccessRequest,
    @Req() req: Request,
  ): Promise<LiveStudentControlsResponse> {
    return {
      student: await this.controls.setAccess(
        auth.user,
        sessionId,
        userId,
        body,
        requestContext(req),
      ),
    };
  }

  @Post('participants/:userId/remove')
  @AccountRateLimit(CONTROL_RATE_LIMIT)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('userId') userId: string,
    @Req() req: Request,
  ): Promise<LiveStudentControlsResponse> {
    return {
      student: await this.controls.remove(auth.user, sessionId, userId, requestContext(req)),
    };
  }

  @Post('participants/:userId/readmit')
  @AccountRateLimit(CONTROL_RATE_LIMIT)
  async readmit(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('userId') userId: string,
    @Req() req: Request,
  ): Promise<LiveStudentControlsResponse> {
    return {
      student: await this.controls.readmit(auth.user, sessionId, userId, requestContext(req)),
    };
  }
}
