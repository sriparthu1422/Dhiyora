import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import { LiveChatController } from './live-chat.controller.js';
import { LiveChatService } from './live-chat.service.js';
import {
  ClassLiveSessionsController,
  LiveSessionsController,
  LiveWebhookController,
} from './live.controller.js';
import { LiveMedia } from './live-media.js';
import { LivePresenceService } from './live-presence.service.js';
import { LiveSessionsService } from './live-sessions.service.js';
import { LiveKitMedia } from './livekit-media.js';

/** Live classes (Layer 2: Sprint 13, ADR 0016) and classroom chat (Sprint 15, ADR 0018). */
@Module({
  imports: [ClassesModule],
  controllers: [
    ClassLiveSessionsController,
    LiveSessionsController,
    LiveChatController,
    LiveWebhookController,
  ],
  providers: [
    { provide: LiveMedia, useClass: LiveKitMedia },
    LiveSessionsService,
    LivePresenceService,
    LiveChatService,
  ],
  exports: [LiveSessionsService],
})
export class LiveModule {}
