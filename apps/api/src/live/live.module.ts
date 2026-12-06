import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import { LiveChatController } from './live-chat.controller.js';
import { LiveChatService } from './live-chat.service.js';
import { LiveControlsController } from './live-controls.controller.js';
import { LiveControlsService } from './live-controls.service.js';
import {
  ClassLiveSessionsController,
  LiveSessionsController,
  LiveWebhookController,
} from './live.controller.js';
import { LiveMedia } from './live-media.js';
import { LivePresenceService } from './live-presence.service.js';
import { LiveSessionsService } from './live-sessions.service.js';
import { LiveKitMedia } from './livekit-media.js';
import { WhiteboardController } from './whiteboard.controller.js';
import { WhiteboardService } from './whiteboard.service.js';

/**
 * Live classes (Layer 2: Sprint 13, ADR 0016), classroom chat (Sprint 15, ADR 0018) and classroom
 * controls (Sprint 16, ADR 0019) and the whiteboard (Sprint 17, ADR 0020).
 */
@Module({
  imports: [ClassesModule],
  controllers: [
    ClassLiveSessionsController,
    LiveSessionsController,
    LiveChatController,
    LiveControlsController,
    WhiteboardController,
    LiveWebhookController,
  ],
  providers: [
    { provide: LiveMedia, useClass: LiveKitMedia },
    LiveSessionsService,
    LivePresenceService,
    LiveChatService,
    LiveControlsService,
    WhiteboardService,
  ],
  exports: [LiveSessionsService],
})
export class LiveModule {}
