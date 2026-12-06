import type { LiveParticipantRole } from '@dhiyora/types';
import { TrackSource, type VideoGrant } from 'livekit-server-sdk';

/** What a student may send into the room (Sprint 16). Chat is the API's, not LiveKit's. */
export interface MediaAccess {
  microphone: boolean;
  camera: boolean;
  screenShare: boolean;
}

/** A student nobody has restricted: camera and microphone, no screen (D2: the teacher allows it). */
export const DEFAULT_STUDENT_ACCESS: MediaAccess = {
  microphone: true,
  camera: true,
  screenShare: false,
};

/** A student's saved permissions (LiveSessionParticipant) as room permissions. */
export function mediaAccessOf(p: {
  microphoneAllowed: boolean;
  cameraAllowed: boolean;
  screenShareAllowed: boolean;
}): MediaAccess {
  return {
    microphone: p.microphoneAllowed,
    camera: p.cameraAllowed,
    screenShare: p.screenShareAllowed,
  };
}

/**
 * What one person may publish. LiveKit reads an empty source list as "everything", so a student
 * allowed nothing gets `canPublish: false` instead (never an empty list).
 */
export function publishRights(
  role: LiveParticipantRole,
  access: MediaAccess = DEFAULT_STUDENT_ACCESS,
): { canPublish: boolean; canPublishSources: TrackSource[] } {
  if (role === 'HOST') {
    return {
      canPublish: true,
      canPublishSources: [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO,
      ],
    };
  }
  const sources: TrackSource[] = [];
  if (access.camera) sources.push(TrackSource.CAMERA);
  if (access.microphone) sources.push(TrackSource.MICROPHONE);
  if (access.screenShare) sources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  return sources.length > 0
    ? { canPublish: true, canPublishSources: sources }
    : { canPublish: false, canPublishSources: [TrackSource.CAMERA] }; // ignored: canPublish is off
}

/**
 * What a room pass allows, by classroom role (S13-4). Kept to the minimum each role needs:
 * - nobody can create, list or administer rooms, or record: only the API does that;
 * - nobody can change their own name or details in the room;
 * - the teacher may publish camera, microphone and screen, and send data messages;
 * - students may publish what the teacher allows them (Sprint 16, ADR 0019): by default camera
 *   and microphone, a screen only when allowed. They cannot send data messages.
 */
export function roomGrant(
  roomName: string,
  role: LiveParticipantRole,
  access?: MediaAccess,
): VideoGrant {
  return {
    room: roomName,
    roomJoin: true,
    roomCreate: false,
    roomList: false,
    roomAdmin: false,
    roomRecord: false,
    canSubscribe: true,
    ...publishRights(role, access),
    canPublishData: role === 'HOST',
    canUpdateOwnMetadata: false,
    hidden: false,
    recorder: false,
  };
}

/** Room name for a session: unique, and never chosen by a user. */
export function roomNameFor(liveSessionId: string): string {
  return `dhiyora-${liveSessionId}`;
}
