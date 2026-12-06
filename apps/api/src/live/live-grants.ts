import type { LiveParticipantRole } from '@dhiyora/types';
import { TrackSource, type VideoGrant } from 'livekit-server-sdk';

/**
 * What a room pass allows, by classroom role (S13-4). Kept to the minimum each role needs:
 * - nobody can create, list or administer rooms, or record: only the API does that;
 * - nobody can change their own name or details in the room;
 * - the teacher may publish camera, microphone and screen, and send data messages;
 * - students may publish camera and microphone only (screen sharing needs the teacher's
 *   permission, Sprint 15–16) and cannot send data messages.
 * Camera and microphone are used in the browser from Sprint 14 (ADR 0017).
 */
export function roomGrant(roomName: string, role: LiveParticipantRole): VideoGrant {
  const host = role === 'HOST';
  return {
    room: roomName,
    roomJoin: true,
    roomCreate: false,
    roomList: false,
    roomAdmin: false,
    roomRecord: false,
    canSubscribe: true,
    canPublish: true,
    canPublishSources: host
      ? [
          TrackSource.CAMERA,
          TrackSource.MICROPHONE,
          TrackSource.SCREEN_SHARE,
          TrackSource.SCREEN_SHARE_AUDIO,
        ]
      : [TrackSource.CAMERA, TrackSource.MICROPHONE],
    canPublishData: host,
    canUpdateOwnMetadata: false,
    hidden: false,
    recorder: false,
  };
}

/** Room name for a session: unique, and never chosen by a user. */
export function roomNameFor(liveSessionId: string): string {
  return `dhiyora-${liveSessionId}`;
}
