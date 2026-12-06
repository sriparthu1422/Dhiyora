import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import {
  ClassLiveSessionsController,
  LiveSessionsController,
  LiveWebhookController,
} from './live.controller.js';
import { LiveMedia } from './live-media.js';
import { LivePresenceService } from './live-presence.service.js';
import { LiveSessionsService } from './live-sessions.service.js';
import { LiveKitMedia } from './livekit-media.js';

/** Live classes (Layer 2, Sprint 13 — Phases 2.1 to 2.3, ADR 0016). */
@Module({
  imports: [ClassesModule],
  controllers: [ClassLiveSessionsController, LiveSessionsController, LiveWebhookController],
  providers: [
    { provide: LiveMedia, useClass: LiveKitMedia },
    LiveSessionsService,
    LivePresenceService,
  ],
  exports: [LiveSessionsService],
})
export class LiveModule {}
