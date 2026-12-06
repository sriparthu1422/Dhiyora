import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessToken,
  DataPacket_Kind,
  RoomServiceClient,
  ServerError,
  TrackSource,
  type WebhookEvent,
  WebhookReceiver,
} from 'livekit-server-sdk';
import type { LiveMuteSource } from '@dhiyora/types';
import type { Env } from '../config/env.js';
import { type MediaAccess, publishRights, roomGrant } from './live-grants.js';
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

  async sendToRoom(roomName: string, topic: string, payload: object, to?: string[]): Promise<void> {
    if (to && to.length === 0) return;
    const data = new TextEncoder().encode(JSON.stringify(payload));
    await ignoreNotFound(
      this.client().sendData(roomName, data, DataPacket_Kind.RELIABLE, {
        topic,
        ...(to && { destinationIdentities: to }),
      }),
    );
  }

  async mute(roomName: string, identity: string, source: LiveMuteSource): Promise<boolean> {
    const client = this.client();
    let person;
    try {
      person = await client.getParticipant(roomName, identity);
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
    const wanted = source === 'microphone' ? TrackSource.MICROPHONE : TrackSource.CAMERA;
    let muted = false;
    for (const track of person.tracks) {
      if (track.source !== wanted || track.muted) continue;
      await ignoreNotFound(client.mutePublishedTrack(roomName, identity, track.sid, true));
      muted = true;
    }
    return muted;
  }

  async muteEveryone(roomName: string, exceptIdentity: string): Promise<number> {
    const client = this.client();
    let people;
    try {
      people = await client.listParticipants(roomName);
    } catch (error) {
      if (isNotFound(error)) return 0;
      throw error;
    }
    let count = 0;
    for (const person of people) {
      if (person.identity === exceptIdentity) continue;
      const on = person.tracks.filter((t) => t.source === TrackSource.MICROPHONE && !t.muted);
      for (const track of on) {
        await ignoreNotFound(client.mutePublishedTrack(roomName, person.identity, track.sid, true));
      }
      if (on.length > 0) count += 1;
    }
    return count;
  }

  async setAccess(roomName: string, identity: string, access: MediaAccess): Promise<void> {
    // LiveKit replaces the whole permission set, so every field is given.
    await ignoreNotFound(
      this.client().updateParticipant(roomName, identity, {
        permission: {
          canSubscribe: true,
          canPublishData: false,
          canUpdateMetadata: false,
          hidden: false,
          ...publishRights('STUDENT', access),
        },
      }),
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
    token.addGrant(roomGrant(request.roomName, request.role, request.access));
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

function isNotFound(error: unknown): boolean {
  return error instanceof ServerError && error.status === 404;
}

async function ignoreNotFound(call: Promise<unknown>): Promise<void> {
  try {
    await call;
  } catch (error) {
    if (isNotFound(error)) return;
    throw error;
  }
}
