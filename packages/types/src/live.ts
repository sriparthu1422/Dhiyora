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

// ── Classroom chat (Sprint 15, Phase 2.6, ADR 0018) ─────────────────────

/** One chat message. A message removed by the teacher keeps its place but loses its text. */
export interface ClassroomMessageView {
  id: string;
  liveSessionId: string;
  senderId: string;
  senderName: string;
  senderRole: LiveParticipantRole;
  /** Plain text; never HTML. Null once removed. */
  body: string | null;
  createdAt: string;
  removed: boolean;
}

export interface ClassroomMessagesResponse {
  /** Oldest first (the most recent 500). */
  messages: ClassroomMessageView[];
  /** Whether students may write (the teacher always may while the class is live). */
  studentChatEnabled: boolean;
  /** Whether the reader may write now. The server checks again on every message. */
  canSend: boolean;
  /** Whether the reader may remove messages and switch student chat off (the class's teacher). */
  canModerate: boolean;
  /** The teacher turned off chat for this reader only (Sprint 16, D5). */
  mutedForYou: boolean;
}

export interface SendClassroomMessageRequest {
  body: string;
}

export interface ClassroomMessageResponse {
  message: ClassroomMessageView;
}

export interface UpdateClassroomChatRequest {
  studentChatEnabled: boolean;
}

export interface ClassroomChatSettingsResponse {
  studentChatEnabled: boolean;
}

/**
 * What the API sends into the LiveKit room on this topic. Only the server sends it: browsers
 * ignore chat events that come from a participant.
 */
export const CLASSROOM_CHAT_TOPIC = 'dhiyora.chat';

export type ClassroomChatEvent =
  | { type: 'message'; message: ClassroomMessageView }
  | { type: 'removed'; messageId: string }
  | { type: 'settings'; studentChatEnabled: boolean };

// ── Classroom controls (Sprint 16, Phase 2.7, ADR 0019) ─────────────────

/** What the teacher lets one student use. LiveKit and the API enforce it. */
export interface LiveStudentAccess {
  microphoneAllowed: boolean;
  cameraAllowed: boolean;
  /** One student at a time (D2). */
  screenShareAllowed: boolean;
  chatAllowed: boolean;
  /** May draw on the whiteboard (Sprint 17, D3). Off by default. */
  whiteboardAllowed: boolean;
}

/** A student's own controls, as they see them. */
export interface LiveMyControls extends LiveStudentAccess {
  handRaisedAt: string | null;
  /** Removed by the teacher: they can't join this session again until let back in (D3). */
  blocked: boolean;
}

/** One student as the teacher's controls show them. */
export interface LiveStudentControls extends LiveMyControls {
  userId: string;
  name: string;
  /** Connected right now (as last reported by LiveKit). */
  connected: boolean;
}

export interface LiveControlsResponse {
  /** True for the class's teacher. */
  canControl: boolean;
  /** Students: their own controls. Null for the teacher. */
  me: LiveMyControls | null;
  /** Teacher: every student who joined or was given settings, by name. Null for students. */
  students: LiveStudentControls[] | null;
}

export interface RaiseHandRequest {
  raised: boolean;
}

export type LiveMuteSource = 'microphone' | 'camera';

export interface MuteParticipantRequest {
  source: LiveMuteSource;
}

/** At least one of the five. */
export type UpdateStudentAccessRequest = Partial<LiveStudentAccess>;

export interface LiveStudentControlsResponse {
  student: LiveStudentControls;
}

export interface LiveMyControlsResponse {
  me: LiveMyControls;
}

export interface MuteEveryoneResponse {
  /** How many students' microphones were turned off. */
  muted: number;
}

/**
 * What the API sends into the LiveKit room on this topic, only to the people concerned: the
 * teacher gets `student` updates; a student gets their own `access` and `muted` events. Browsers
 * ignore events that come from a participant.
 */
export const CLASSROOM_CONTROLS_TOPIC = 'dhiyora.controls';

export type ClassroomControlsEvent =
  | { type: 'student'; student: LiveStudentControls }
  | { type: 'access'; me: LiveMyControls }
  | { type: 'muted'; source: LiveMuteSource };

// ── Whiteboard (Sprint 17, Phase 2.8, ADR 0020) ─────────────────────────

/** A board as one reader receives it. The board itself is a Yjs document. */
export interface WhiteboardState {
  /**
   * Raised when the teacher brings back a saved copy. Changes made on an older epoch are refused;
   * the page loads the board again.
   */
  epoch: number;
  /** A Yjs update in base64: the whole board, or (with `since`) only what the reader is missing. */
  update: string;
  /** Whether the reader may draw now. The server checks every change again. */
  canDraw: boolean;
  /** Why the reader may not draw, or null. */
  drawRefusal: string | null;
  /** The class's teacher while the class is live: pages, clearing, images, copies and settings. */
  canManage: boolean;
  /** Every student may draw (D3). Otherwise only students the teacher allowed. */
  studentsCanDraw: boolean;
  /** The class is live (drawing is possible at all). */
  live: boolean;
  /** The reader's own Yjs client IDs on this board: the drawings they may change (D4). */
  myClientIds: number[];
}

export interface WhiteboardResponse {
  board: WhiteboardState;
}

export interface UpdateWhiteboardRequest {
  studentsCanDraw: boolean;
}

export interface WhiteboardSettingsResponse {
  studentsCanDraw: boolean;
}

/** A saved copy of a board. */
export interface WhiteboardSnapshotView {
  id: string;
  createdAt: string;
  /** Null for copies saved automatically when the class ended. */
  createdByName: string | null;
  automatic: boolean;
  sizeBytes: number;
}

export interface WhiteboardSnapshotsResponse {
  snapshots: WhiteboardSnapshotView[];
}

export interface WhiteboardSnapshotResponse {
  snapshot: WhiteboardSnapshotView;
}

/** An image uploaded for the board, served through the API (same origin, so export works). */
export interface WhiteboardImageView {
  fileId: string;
  url: string;
}

export interface WhiteboardImageResponse {
  image: WhiteboardImageView;
}

/** Board changes are sent to the API as raw bytes (a Yjs update) with this content type. */
export const WHITEBOARD_UPDATE_CONTENT_TYPE = 'application/x-dhiyora-whiteboard-update';

/**
 * What the API sends into the LiveKit room on this topic. Only the server sends it: browsers
 * ignore whiteboard events that come from a participant.
 * - `update`: a checked, saved change (base64 Yjs update);
 * - `fetch`: a change too large for a room message: read what is missing from the API;
 * - `reset`: the teacher brought back a saved copy: load the board again;
 * - `settings`: "Everyone can draw" changed.
 */
export const WHITEBOARD_TOPIC = 'dhiyora.whiteboard';

export type WhiteboardEvent =
  | { type: 'update'; epoch: number; update: string }
  | { type: 'fetch'; epoch: number }
  | { type: 'reset'; epoch: number }
  | { type: 'settings'; studentsCanDraw: boolean };
