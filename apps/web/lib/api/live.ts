import type {
  ClassroomChatSettingsResponse,
  ClassroomMessageResponse,
  ClassroomMessagesResponse,
  ClassroomMessageView,
  JoinLiveSessionResponse,
  LiveSessionDetail,
  LiveSessionResponse,
  LiveSessionsResponse,
  ScheduleLiveSessionRequest,
  UpdateLiveSessionRequest,
} from '@dhiyora/types';
import { apiFetch } from './client';

const id = encodeURIComponent;
const one = (sessionId: string) => `/live-sessions/${id(sessionId)}`;

export const liveKeys = {
  all: ['live'] as const,
  mine: ['live', 'mine'] as const,
  forClass: (classId: string) => ['live', 'class', classId] as const,
  detail: (sessionId: string) => ['live', 'session', sessionId] as const,
  chat: (sessionId: string) => ['live', 'chat', sessionId] as const,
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
