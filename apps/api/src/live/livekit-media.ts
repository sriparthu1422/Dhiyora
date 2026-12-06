import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessToken,
  DataPacket_Kind,
  RoomServiceClient,
  ServerError,
  type WebhookEvent,
  WebhookReceiver,
} from 'livekit-server-sdk';
import type { Env } from '../config/env.js';
import { roomGrant } from './live-grants.js';
import {
  LiveMedia,
  type MediaEvent,
  ROOM_EMPTY_TIMEOUT_SECONDS,
  ROOM_MAX_PARTICIPANTS,
  ROOM_PASS_TTL_SECONDS,
  type RoomPass,
  type RoomPassRequest,
} from './live-media.js';

/** LiveKit through its server SDK (ADR 0016). The API secret never leaves the API. */
@Injectable()
export class LiveKitMedia extends LiveMedia {
  readonly enabled: boolean;
  readonly publicUrl: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly rooms: RoomServiceClient | null;
  private readonly webhooks: WebhookReceiver | null;

  constructor(config: ConfigService<Env, true>) {
    super();
    const url = config.get('LIVEKIT_URL', { infer: true });
    this.apiKey = config.get('LIVEKIT_API_KEY', { infer: true }) ?? '';
    this.apiSecret = config.get('LIVEKIT_API_SECRET', { infer: true }) ?? '';
    this.enabled = Boolean(url && this.apiKey && this.apiSecret);
    this.publicUrl =
      config.get('LIVEKIT_PUBLIC_URL', { infer: true }) ?? (url ? url.replace(/^http/, 'ws') : '');
    this.rooms = this.enabled ? new RoomServiceClient(url!, this.apiKey, this.apiSecret) : null;
    this.webhooks = this.enabled ? new WebhookReceiver(this.apiKey, this.apiSecret) : null;
  }

  async openRoom(roomName: string): Promise<void> {
    await this.client().createRoom({
      name: roomName,
      emptyTimeout: ROOM_EMPTY_TIMEOUT_SECONDS,
      departureTimeout: ROOM_EMPTY_TIMEOUT_SECONDS,
      maxParticipants: ROOM_MAX_PARTICIPANTS,
    });
  }

  async closeRoom(roomName: string): Promise<void> {
    await ignoreNotFound(this.client().deleteRoom(roomName));
  }

  async removeParticipant(roomName: string, identity: string): Promise<void> {
    await ignoreNotFound(this.client().removeParticipant(roomName, identity));
  }

  async sendToRoom(roomName: string, topic: string, payload: object): Promise<void> {
    const data = new TextEncoder().encode(JSON.stringify(payload));
    await ignoreNotFound(
      this.client().sendData(roomName, data, DataPacket_Kind.RELIABLE, { topic }),
    );
  }

  async issuePass(request: RoomPassRequest): Promise<RoomPass> {
    this.client(); // refuses when not set up
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: request.identity,
      name: request.name,
      ttl: ROOM_PASS_TTL_SECONDS,
      metadata: JSON.stringify({ role: request.role }),
    });
    token.addGrant(roomGrant(request.roomName, request.role));
    const jwt = await token.toJwt();
    return { token: jwt, expiresAt: new Date(Date.now() + ROOM_PASS_TTL_SECONDS * 1000) };
  }

  async readWebhook(body: string, authorization: string | undefined): Promise<MediaEvent> {
    if (!this.webhooks) throw new Error('Live classes are not set up');
    // Checks the signed Authorization header: our key, valid signature, and the body's SHA-256.
    const event = await this.webhooks.receive(body, authorization);
    return toMediaEvent(event);
  }

  private client(): RoomServiceClient {
    if (!this.rooms) throw new Error('Live classes are not set up');
    return this.rooms;
  }
}

export function toMediaEvent(event: WebhookEvent): MediaEvent {
  const kind: MediaEvent['kind'] =
    event.event === 'participant_joined' ||
    event.event === 'participant_left' ||
    event.event === 'room_finished'
      ? event.event
      : event.event === 'participant_connection_aborted'
        ? 'participant_left'
        : 'other';
  const p = event.participant;
  return {
    id: event.id,
    kind,
    roomName: event.room?.name ?? null,
    participant: p ? { identity: p.identity, sid: p.sid } : null,
    at: event.createdAt ? new Date(Number(event.createdAt) * 1000) : new Date(),
  };
}

async function ignoreNotFound(call: Promise<unknown>): Promise<void> {
  try {
    await call;
  } catch (error) {
    if (error instanceof ServerError && error.status === 404) return;
    throw error;
  }
}
