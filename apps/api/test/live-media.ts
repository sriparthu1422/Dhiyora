import { createHash } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { AccessToken } from 'livekit-server-sdk';
import type { Env } from '../src/config/env.js';
import { LiveKitMedia } from '../src/live/livekit-media.js';

/** Key and secret of the stand-in LiveKit server (tests only). */
export const TEST_LIVEKIT = {
  url: 'http://livekit.test',
  publicUrl: 'ws://livekit.test',
  key: 'test-key',
  secret: 'integration_test_livekit_secret_0123456789',
} as const;

/**
 * Stand-in for the LiveKit server in API integration tests. Room passes and webhook signatures go
 * through the real LiveKitMedia code (real JWTs); only the calls to the LiveKit server (open,
 * close, remove, send) are recorded here instead of sent.
 */
export class FakeLiveMedia extends LiveKitMedia {
  readonly openRooms = new Set<string>();
  readonly closedRooms: string[] = [];
  readonly removed: Array<{ roomName: string; identity: string }> = [];
  /** What the API sent into rooms (classroom chat), decoded. */
  readonly sent: Array<{ roomName: string; topic: string; payload: unknown }> = [];
  /** Makes the next call to the LiveKit server fail (LiveKit unreachable). */
  failNext = false;

  constructor() {
    const values: Partial<Record<keyof Env, string>> = {
      LIVEKIT_URL: TEST_LIVEKIT.url,
      LIVEKIT_PUBLIC_URL: TEST_LIVEKIT.publicUrl,
      LIVEKIT_API_KEY: TEST_LIVEKIT.key,
      LIVEKIT_API_SECRET: TEST_LIVEKIT.secret,
    };
    super({ get: (key: keyof Env) => values[key] } as unknown as ConfigService<Env, true>);
  }

  override openRoom(roomName: string): Promise<void> {
    this.maybeFail();
    this.openRooms.add(roomName);
    return Promise.resolve();
  }

  override closeRoom(roomName: string): Promise<void> {
    this.maybeFail();
    this.openRooms.delete(roomName);
    this.closedRooms.push(roomName);
    return Promise.resolve();
  }

  override removeParticipant(roomName: string, identity: string): Promise<void> {
    this.maybeFail();
    this.removed.push({ roomName, identity });
    return Promise.resolve();
  }

  override sendToRoom(roomName: string, topic: string, payload: object): Promise<void> {
    this.maybeFail();
    // Round-trip through JSON, as the real call does.
    this.sent.push({ roomName, topic, payload: JSON.parse(JSON.stringify(payload)) as unknown });
    return Promise.resolve();
  }

  reset(): void {
    this.sent.length = 0;
    this.openRooms.clear();
    this.closedRooms.length = 0;
    this.removed.length = 0;
    this.failNext = false;
  }

  private maybeFail(): void {
    if (!this.failNext) return;
    this.failNext = false;
    throw new Error('connect ECONNREFUSED livekit.test');
  }
}

/** A webhook body and Authorization header signed the way LiveKit signs them. */
export async function signWebhook(
  event: object,
  secret: string = TEST_LIVEKIT.secret,
): Promise<{ body: string; authorization: string }> {
  const body = JSON.stringify(event);
  const token = new AccessToken(TEST_LIVEKIT.key, secret);
  token.sha256 = createHash('sha256').update(body).digest('base64');
  return { body, authorization: await token.toJwt() };
}
