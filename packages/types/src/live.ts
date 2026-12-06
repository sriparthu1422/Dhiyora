/**
 * Live classes (Layer 2, Sprint 13 — Phases 2.1 to 2.3, ADR 0016). Every live session belongs to
 * an existing Dhiyora class; the class's teacher hosts it and enrolled students join it.
 */

export type LiveSessionStatus = 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';

export type LiveSessionEndReason = 'HOST_ENDED' | 'ROOM_EMPTY';

export type LiveParticipantRole = 'HOST' | 'STUDENT';

/**
 * Where the session stands for the reader, worked out by the server:
 * - `upcoming`: scheduled; the teacher cannot start it yet;
 * - `ready`: scheduled and within the start window (from 15 minutes before);
 * - `live`, `ended`, `cancelled`: as stored;
 * - `missed`: scheduled, but its end time passed without it being started.
 */
export type LiveSessionPhase = 'upcoming' | 'ready' | 'live' | 'ended' | 'cancelled' | 'missed';

/** How the reader relates to the session's class. */
export type LiveViewerRole = 'host' | 'student' | 'administer';

/** What the reader may do now. The server checks again on every request. */
export interface LiveSessionActions {
  edit: boolean;
  cancel: boolean;
  start: boolean;
  end: boolean;
  join: boolean;
}

export interface LiveSessionSummary {
  id: string;
  classId: string;
  className: string;
  title: string;
  description: string | null;
  hostName: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  status: LiveSessionStatus;
  phase: LiveSessionPhase;
  startedAt: string | null;
  endedAt: string | null;
  endReason: LiveSessionEndReason | null;
  cancelledAt: string | null;
  /** The earliest time the teacher can start it. */
  startOpensAt: string;
  viewerRole: LiveViewerRole;
  actions: LiveSessionActions;
}

/** A person's presence in the session (seen by the teacher and school administrators). */
export interface LiveParticipantView {
  userId: string;
  name: string;
  role: LiveParticipantRole;
  /** Connected right now (as last reported by LiveKit). */
  connected: boolean;
  firstJoinedAt: string | null;
  lastLeftAt: string | null;
  /** Time in the room, including the current connection. */
  totalSeconds: number;
  joinCount: number;
  removedAt: string | null;
}

export interface LiveSessionDetail extends LiveSessionSummary {
  /** Null for students. */
  participants: LiveParticipantView[] | null;
}

export interface LiveSessionsResponse {
  /** False when live classes are not set up on this server (no LiveKit settings). */
  enabled: boolean;
  live: LiveSessionSummary[];
  /** Scheduled sessions that have not ended yet, soonest first. */
  upcoming: LiveSessionSummary[];
  /** Ended, cancelled or missed sessions, most recent first (at most 30). */
  past: LiveSessionSummary[];
}

export interface LiveSessionResponse {
  session: LiveSessionDetail;
}

export interface ScheduleLiveSessionRequest {
  title: string;
  description?: string | null;
  /** ISO-8601 with offset. Not in the past. */
  scheduledStartAt: string;
  /** 5 to 240 minutes (S13-D3). */
  durationMinutes: number;
}

/** Only while the session is scheduled. */
export type UpdateLiveSessionRequest = Partial<ScheduleLiveSessionRequest>;

/** A short-lived pass for one LiveKit room (S13-4). */
export interface JoinLiveSessionResponse {
  /** LiveKit address for the browser (ws/wss). */
  url: string;
  /** Signed room pass; valid for joining until `expiresAt`. */
  token: string;
  expiresAt: string;
  role: LiveParticipantRole;
  /** The reader's identity in the room (their Dhiyora user ID). */
  identity: string;
}
