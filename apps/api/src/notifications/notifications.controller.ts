import type {
  NotificationsResponse,
  NotificationView,
  ReadAllResponse,
  UnreadCountResponse,
} from '@dhiyora/types';
import { notificationsQuerySchema } from '@dhiyora/validation';
import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { AccountRateLimit } from '../common/rate-limits.js';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { NotificationsService } from './notifications.service.js';

/** Marking as read: generous for normal use, limited against scripted floods. */
export const READ_RATE_LIMIT = { limit: 120, ttl: 60_000 };

/** Your own in-app notifications (Phase 1.11). Nobody can read or change another user's. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(notificationsQuerySchema))
    query: z.infer<typeof notificationsQuerySchema>,
  ): Promise<NotificationsResponse> {
    return this.notifications.list(auth.user, query.before, query.limit);
  }

  /** Polled by the bell every 60 seconds (S10-8). */
  @Get('unread-count')
  async unreadCount(@CurrentAuth() auth: AuthContext): Promise<UnreadCountResponse> {
    return { count: await this.notifications.unreadCount(auth.user) };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @AccountRateLimit(READ_RATE_LIMIT)
  markAllRead(@CurrentAuth() auth: AuthContext): Promise<ReadAllResponse> {
    return this.notifications.markAllRead(auth.user);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @AccountRateLimit(READ_RATE_LIMIT)
  async markRead(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<{ notification: NotificationView }> {
    return { notification: await this.notifications.markRead(auth.user, id) };
  }
}
