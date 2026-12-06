import type { LiveMuteSource, LiveParticipantRole } from '@dhiyora/types';
import type { MediaAccess } from './live-grants.js';

/** What LiveKit reported through its webhook, reduced to what Dhiyora uses. */
export interface MediaEvent {
  /** LiveKit's event ID (a resent webhook carries the same one). */
  id: string;
  kind: 'participant_joined' | 'participant_left' | 'room_finished' | 'other';
  roomName: string | null;
  participant: { identity: string; sid: string } | null;
  at: Date;
}

export interface RoomPassRequest {
  roomName: string;
  /** The Dhiyora user ID. */
  identity: string;
  name: string;
  role: LiveParticipantRole;
  /** Students: what the teacher lets them publish (Sprint 16). Defaults to camera and microphone. */
  access?: MediaAccess;
}

export interface RoomPass {
  token: string;
  expiresAt: Date;
}

/**
 * The media server for live classes, behind one interface (ADR 0016): the rest of the API never
 * talks to LiveKit directly, and tests replace it with a stand-in.
 */
export abstract class LiveMedia {
  /** False when no LiveKit settings are configured: live classes answer "not set up". */
  abstract readonly enabled: boolean;
  /** The address browsers connect to (ws/wss). */
  abstract readonly publicUrl: string;

  /** Opens the room (again is fine). Rooms are never created by joining (auto_create is off). */
  abstract openRoom(roomName: string): Promise<void>;
  /** Closes the room and disconnects everyone. A room that is already gone is fine. */
  abstract closeRoom(roomName: string): Promise<void>;
  /** Disconnects one person. Someone who is not connected is fine. */
  abstract removeParticipant(roomName: string, identity: string): Promise<void>;
  /** A signed pass for one room and one identity, valid for a few minutes. */
  abstract issuePass(request: RoomPassRequest): Promise<RoomPass>;
  /**
   * Sends a message from the server to everyone in the room (Sprint 15: classroom chat), or only
   * to the identities in `to` (Sprint 16: classroom controls). Reliable and ordered; people who
   * are not connected get nothing and read the saved state instead.
   */
  abstract sendToRoom(
    roomName: string,
    topic: string,
    payload: object,
    to?: string[],
  ): Promise<void>;
  /**
   * Turns off one person's microphone or camera on the server (Sprint 16, D1). They may turn it
   * on again unless they are no longer allowed to. False if it was not on (or they are not here).
   */
  abstract mute(roomName: string, identity: string, source: LiveMuteSource): Promise<boolean>;
  /** Turns off every microphone in the room except `exceptIdentity`'s; returns how many. */
  abstract muteEveryone(roomName: string, exceptIdentity: string): Promise<number>;
  /**
   * Changes what a connected student may publish (Sprint 16). LiveKit applies it at once; someone
   * who is not connected is fine (their next room pass carries it).
   */
  abstract setAccess(roomName: string, identity: string, access: MediaAccess): Promise<void>;
  /** Checks the webhook's signature and reads it; throws if it is not from our LiveKit server. */
  abstract readWebhook(body: string, authorization: string | undefined): Promise<MediaEvent>;
}

/** Rooms close 10 minutes after the last person leaves, or if nobody joins (S13-D3). */
export const ROOM_EMPTY_TIMEOUT_SECONDS = 600;
/** A pass is only used to connect; people already connected stay connected (S13-4). */
export const ROOM_PASS_TTL_SECONDS = 600;
/** The largest planned class in the load tests (testing rules: 25, 50 and 100). */
export const ROOM_MAX_PARTICIPANTS = 100;
