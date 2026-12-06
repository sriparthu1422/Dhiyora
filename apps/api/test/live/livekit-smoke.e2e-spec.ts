import type { ConfigService } from '@nestjs/config';
import { RoomServiceClient, TokenVerifier } from 'livekit-server-sdk';
import type { Env } from '../../src/config/env.js';
import { LiveKitMedia } from '../../src/live/livekit-media.js';

/**
 * S13-7: the LiveKit adapter against the real LiveKit server started by `pnpm db:up` (and in CI).
 * The other integration tests use a stand-in; this one proves the real calls work.
 */
const settings = {
  LIVEKIT_URL: process.env.LIVEKIT_URL,
  LIVEKIT_PUBLIC_URL: process.env.LIVEKIT_PUBLIC_URL,
  LIVEKIT_API_KEY: process.env.LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET: process.env.LIVEKIT_API_SECRET,
};
const configured = Boolean(
  settings.LIVEKIT_URL && settings.LIVEKIT_API_KEY && settings.LIVEKIT_API_SECRET,
);
if (process.env.CI && !configured) {
  throw new Error('CI must run the LiveKit smoke test: set LIVEKIT_URL, _API_KEY and _API_SECRET');
}

describe.skipIf(!configured)('LiveKit adapter against the real LiveKit server (smoke)', () => {
  const media = new LiveKitMedia({
    get: (key: keyof Env) => settings[key as keyof typeof settings],
  } as unknown as ConfigService<Env, true>);
  const rooms = new RoomServiceClient(
    settings.LIVEKIT_URL!,
    settings.LIVEKIT_API_KEY,
    settings.LIVEKIT_API_SECRET,
  );
  const roomName = `dhiyora-smoke-${Date.now()}`;

  afterAll(async () => {
    await media.closeRoom(roomName);
  });

  it('opens a room with the agreed settings, issues a pass and closes the room', async () => {
    expect(media.enabled).toBe(true);
    await media.openRoom(roomName);
    await media.openRoom(roomName); // again is fine
    const [room] = await rooms.listRooms([roomName]);
    expect(room).toMatchObject({
      name: roomName,
      emptyTimeout: 600,
      departureTimeout: 600,
      maxParticipants: 100,
    });

    const pass = await media.issuePass({
      roomName,
      identity: 'smoke-user',
      name: 'Smoke',
      role: 'STUDENT',
    });
    const claims = await new TokenVerifier(
      settings.LIVEKIT_API_KEY!,
      settings.LIVEKIT_API_SECRET!,
    ).verify(pass.token);
    expect(claims.video?.room).toBe(roomName);

    // Removing someone who is not connected, and closing twice, are both fine.
    await media.removeParticipant(roomName, 'nobody');
    await media.closeRoom(roomName);
    await media.closeRoom(roomName);
    expect(await rooms.listRooms([roomName])).toEqual([]);
  });
});
