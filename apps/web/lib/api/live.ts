import type {
  ClassroomChatSettingsResponse,
  ClassroomMessageResponse,
  ClassroomMessagesResponse,
  ClassroomMessageView,
  JoinLiveSessionResponse,
  LiveControlsResponse,
  LiveMuteSource,
  LiveMyControls,
  LiveMyControlsResponse,
  LiveStudentControls,
  LiveStudentControlsResponse,
  MuteEveryoneResponse,
  UpdateStudentAccessRequest,
  LiveSessionDetail,
  LiveSessionResponse,
  LiveSessionsResponse,
  ScheduleLiveSessionRequest,
  UpdateLiveSessionRequest,
  WhiteboardImageResponse,
  WhiteboardImageView,
  WhiteboardResponse,
  WhiteboardSettingsResponse,
  WhiteboardSnapshotResponse,
  WhiteboardSnapshotsResponse,
  WhiteboardSnapshotView,
  WhiteboardState,
} from '@dhiyora/types';
import { CSRF_HEADER, WHITEBOARD_UPDATE_CONTENT_TYPE } from '@dhiyora/types';
import { toBase64 } from '../whiteboard';
import { ApiError, apiFetch, getCsrfToken } from './client';
import { postForm, type UploadHandle } from './upload';

const id = encodeURIComponent;
const one = (sessionId: string) => `/live-sessions/${id(sessionId)}`;

export const liveKeys = {
  all: ['live'] as const,
  mine: ['live', 'mine'] as const,
  forClass: (classId: string) => ['live', 'class', classId] as const,
  detail: (sessionId: string) => ['live', 'session', sessionId] as const,
  chat: (sessionId: string) => ['live', 'chat', sessionId] as const,
  controls: (sessionId: string) => ['live', 'controls', sessionId] as const,
  whiteboardCopies: (sessionId: string) => ['live', 'whiteboard-copies', sessionId] as const,
};

/** Every class the user teaches or attends, or one class (`classId`). */
export function fetchLiveSessions(classId?: string): Promise<LiveSessionsResponse> {
  return apiFetch<LiveSessionsResponse>(
    classId ? `/live-sessions?classId=${id(classId)}` : '/live-sessions',
  );
}

export async function fetchLiveSession(sessionId: string): Promise<LiveSessionDetail> {
  return (await apiFetch<LiveSessionResponse>(one(sessionId))).session;
}

export async function scheduleLiveSession(
  classId: string,
  input: ScheduleLiveSessionRequest,
): Promise<LiveSessionDetail> {
  return (
    await apiFetch<LiveSessionResponse>(`/classes/${id(classId)}/live-sessions`, {
      method: 'POST',
      body: input,
    })
  ).session;
}

export async function updateLiveSession(
  sessionId: string,
  input: UpdateLiveSessionRequest,
): Promise<LiveSessionDetail> {
  return (await apiFetch<LiveSessionResponse>(one(sessionId), { method: 'PATCH', body: input }))
    .session;
}

export async function liveSessionAction(
  sessionId: string,
  action: 'start' | 'end' | 'cancel',
): Promise<LiveSessionDetail> {
  return (await apiFetch<LiveSessionResponse>(`${one(sessionId)}/${action}`, { method: 'POST' }))
    .session;
}

/** A short-lived pass for the room (S13-4). */
export function joinLiveSession(sessionId: string): Promise<JoinLiveSessionResponse> {
  return apiFetch<JoinLiveSessionResponse>(`${one(sessionId)}/join`, { method: 'POST' });
}

// ── Classroom chat (Sprint 15, ADR 0018) ────────────────────────────────

export function fetchClassroomMessages(sessionId: string): Promise<ClassroomMessagesResponse> {
  return apiFetch<ClassroomMessagesResponse>(`${one(sessionId)}/messages`);
}

export async function sendClassroomMessage(
  sessionId: string,
  body: string,
): Promise<ClassroomMessageView> {
  return (
    await apiFetch<ClassroomMessageResponse>(`${one(sessionId)}/messages`, {
      method: 'POST',
      body: { body },
    })
  ).message;
}

export function removeClassroomMessage(sessionId: string, messageId: string): Promise<void> {
  return apiFetch<void>(`${one(sessionId)}/messages/${id(messageId)}`, { method: 'DELETE' });
}

export function setStudentChat(
  sessionId: string,
  studentChatEnabled: boolean,
): Promise<ClassroomChatSettingsResponse> {
  return apiFetch<ClassroomChatSettingsResponse>(`${one(sessionId)}/chat`, {
    method: 'PATCH',
    body: { studentChatEnabled },
  });
}

// ── Classroom controls (Sprint 16, ADR 0019) ────────────────────────────

const student = (sessionId: string, userId: string) =>
  `${one(sessionId)}/participants/${id(userId)}`;

export function fetchControls(sessionId: string): Promise<LiveControlsResponse> {
  return apiFetch<LiveControlsResponse>(`${one(sessionId)}/controls`);
}

/** A student raises or lowers their own hand (LIVE-08). */
export async function raiseHand(sessionId: string, raised: boolean): Promise<LiveMyControls> {
  return (
    await apiFetch<LiveMyControlsResponse>(`${one(sessionId)}/hand`, {
      method: 'PUT',
      body: { raised },
    })
  ).me;
}

export async function lowerStudentHand(
  sessionId: string,
  userId: string,
): Promise<LiveStudentControls> {
  return (
    await apiFetch<LiveStudentControlsResponse>(`${student(sessionId, userId)}/hand`, {
      method: 'DELETE',
    })
  ).student;
}

export function muteStudent(
  sessionId: string,
  userId: string,
  source: LiveMuteSource,
): Promise<void> {
  return apiFetch<void>(`${student(sessionId, userId)}/mute`, {
    method: 'POST',
    body: { source },
  });
}

export function muteEveryone(sessionId: string): Promise<MuteEveryoneResponse> {
  return apiFetch<MuteEveryoneResponse>(`${one(sessionId)}/mute-all`, { method: 'POST' });
}

export async function setStudentAccess(
  sessionId: string,
  userId: string,
  changes: UpdateStudentAccessRequest,
): Promise<LiveStudentControls> {
  return (
    await apiFetch<LiveStudentControlsResponse>(student(sessionId, userId), {
      method: 'PATCH',
      body: changes,
    })
  ).student;
}

export async function removeStudent(
  sessionId: string,
  userId: string,
  action: 'remove' | 'readmit',
): Promise<LiveStudentControls> {
  return (
    await apiFetch<LiveStudentControlsResponse>(`${student(sessionId, userId)}/${action}`, {
      method: 'POST',
    })
  ).student;
}

// ── Whiteboard (Sprint 17, ADR 0020) ──────────────────────────────────

const board = (sessionId: string) => `${one(sessionId)}/whiteboard`;

/** The board, or with `since` (this page's board position) only what it is missing. */
export async function fetchWhiteboard(
  sessionId: string,
  since?: Uint8Array,
): Promise<WhiteboardState> {
  const query = since ? `?since=${encodeURIComponent(toBase64(since))}` : '';
  return (await apiFetch<WhiteboardResponse>(`${board(sessionId)}${query}`)).board;
}

/** One batch of board changes, sent as raw bytes. A network failure rejects with status 0. */
export async function sendWhiteboardUpdate(
  sessionId: string,
  epoch: number,
  update: Uint8Array,
): Promise<void> {
  const csrf = await getCsrfToken();
  let res: Response;
  try {
    res = await fetch(`/api${board(sessionId)}/updates?epoch=${epoch}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'content-type': WHITEBOARD_UPDATE_CONTENT_TYPE,
        [CSRF_HEADER]: csrf,
      },
      body: new Uint8Array(update),
    });
  } catch {
    throw new ApiError(0, 'Couldn’t reach Dhiyora. Your drawing is sent when you’re back.');
  }
  if (res.ok) return;
  let message = `Request failed (HTTP ${res.status})`;
  try {
    const body = (await res.json()) as { message?: unknown };
    if (typeof body.message === 'string') message = body.message;
  } catch {
    // Not JSON.
  }
  throw new ApiError(res.status, message);
}

export async function setStudentsCanDraw(
  sessionId: string,
  studentsCanDraw: boolean,
): Promise<boolean> {
  return (
    await apiFetch<WhiteboardSettingsResponse>(board(sessionId), {
      method: 'PATCH',
      body: { studentsCanDraw },
    })
  ).studentsCanDraw;
}

export async function fetchWhiteboardCopies(sessionId: string): Promise<WhiteboardSnapshotView[]> {
  return (await apiFetch<WhiteboardSnapshotsResponse>(`${board(sessionId)}/snapshots`)).snapshots;
}

export async function saveWhiteboardCopy(sessionId: string): Promise<WhiteboardSnapshotView> {
  return (
    await apiFetch<WhiteboardSnapshotResponse>(`${board(sessionId)}/snapshots`, {
      method: 'POST',
    })
  ).snapshot;
}

export function restoreWhiteboardCopy(sessionId: string, snapshotId: string): Promise<void> {
  return apiFetch<void>(`${board(sessionId)}/snapshots/${id(snapshotId)}/restore`, {
    method: 'POST',
  });
}

export function uploadWhiteboardImage(
  sessionId: string,
  file: File,
  onProgress: (fraction: number) => void,
): UploadHandle<WhiteboardImageView> {
  return postForm(
    `${board(sessionId)}/images`,
    (form) => form.append('file', file),
    onProgress,
    (body) => (body as WhiteboardImageResponse).image,
  );
}
