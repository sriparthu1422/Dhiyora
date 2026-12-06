import type {
  ClassroomChatSettingsResponse,
  ClassroomMessageResponse,
  ClassroomMessagesResponse,
  SendClassroomMessageRequest,
  UpdateClassroomChatRequest,
} from '@dhiyora/types';
import { sendClassroomMessageSchema, updateClassroomChatSchema } from '@dhiyora/validation';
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
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { AccountRateLimit } from '../common/rate-limits.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CHAT_RATE_LIMIT, LiveChatService } from './live-chat.service.js';

/** Classroom chat of one live session (Sprint 15, ADR 0018). Signed in and CSRF-checked. */
@Controller('live-sessions/:sessionId')
export class LiveChatController {
  constructor(private readonly chat: LiveChatService) {}

  @Get('messages')
  messages(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
  ): Promise<ClassroomMessagesResponse> {
    return this.chat.list(auth.user, sessionId);
  }

  @Post('messages')
  @AccountRateLimit(CHAT_RATE_LIMIT)
  async send(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Body(new ZodValidationPipe(sendClassroomMessageSchema)) body: SendClassroomMessageRequest,
  ): Promise<ClassroomMessageResponse> {
    return { message: await this.chat.send(auth.user, sessionId, body.body) };
  }

  @Delete('messages/:messageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('messageId') messageId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.chat.remove(auth.user, sessionId, messageId, requestContext(req));
  }

  @Patch('chat')
  async settings(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Body(new ZodValidationPipe(updateClassroomChatSchema)) body: UpdateClassroomChatRequest,
    @Req() req: Request,
  ): Promise<ClassroomChatSettingsResponse> {
    return {
      studentChatEnabled: await this.chat.setStudentChat(
        auth.user,
        sessionId,
        body.studentChatEnabled,
        requestContext(req),
      ),
    };
  }
}
