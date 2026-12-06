import type {
  ClassroomChatEvent,
  ClassroomMessagesResponse,
  ClassroomMessageView,
} from '@dhiyora/types';

/**
 * Plain helpers for the classroom chat (Sprint 15, ADR 0018). The API saves every message and
 * sends it into the LiveKit room; the page merges what arrives with the history it read.
 */

/** Oldest first; the same message arriving twice (sent, then received from the room) once. */
export function mergeMessages(
  current: ClassroomMessageView[],
  incoming: ClassroomMessageView[],
): ClassroomMessageView[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const message of incoming) {
    const known = byId.get(message.id);
    // A removal wins over an earlier copy that still has the text.
    byId.set(message.id, known?.removed ? known : message);
  }
  return [...byId.values()].sort((a, b) =>
    a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt),
  );
}

/**
 * Reads a chat event from the room. Anything that is not exactly one of the three shapes the API
 * sends is ignored (null).
 */
export function parseChatEvent(payload: Uint8Array): ClassroomChatEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const event = value as Record<string, unknown>;
  switch (event.type) {
    case 'message':
      return isMessage(event.message) ? { type: 'message', message: event.message } : null;
    case 'removed':
      return typeof event.messageId === 'string'
        ? { type: 'removed', messageId: event.messageId }
        : null;
    case 'settings':
      return typeof event.studentChatEnabled === 'boolean'
        ? { type: 'settings', studentChatEnabled: event.studentChatEnabled }
        : null;
    default:
      return null;
  }
}

function isMessage(value: unknown): value is ClassroomMessageView {
  if (!value || typeof value !== 'object') return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === 'string' &&
    typeof m.liveSessionId === 'string' &&
    typeof m.senderId === 'string' &&
    typeof m.senderName === 'string' &&
    (m.senderRole === 'HOST' || m.senderRole === 'STUDENT') &&
    (typeof m.body === 'string' || m.body === null) &&
    typeof m.createdAt === 'string' &&
    typeof m.removed === 'boolean'
  );
}

/** The chat as the page holds it, after an event from the room. */
export function applyChatEvent(
  chat: ClassroomMessagesResponse,
  event: ClassroomChatEvent,
  sessionId: string,
): ClassroomMessagesResponse {
  switch (event.type) {
    case 'message':
      if (event.message.liveSessionId !== sessionId) return chat;
      return { ...chat, messages: mergeMessages(chat.messages, [event.message]) };
    case 'removed':
      return {
        ...chat,
        messages: chat.messages.map((m) =>
          m.id === event.messageId ? { ...m, body: null, removed: true } : m,
        ),
      };
    case 'settings':
      return {
        ...chat,
        studentChatEnabled: event.studentChatEnabled,
        // The teacher always may write while live; students follow the setting, unless the
        // teacher turned chat off for them alone (Sprint 16, D5).
        canSend: chat.canModerate ? chat.canSend : event.studentChatEnabled && !chat.mutedForYou,
      };
  }
}

/** The chat after the teacher changed this student's own chat permission (Sprint 16, D5). */
export function withChatAllowed(
  chat: ClassroomMessagesResponse,
  allowed: boolean,
): ClassroomMessagesResponse {
  if (chat.canModerate || chat.mutedForYou === !allowed) return chat;
  return { ...chat, mutedForYou: !allowed, canSend: allowed && chat.studentChatEnabled };
}

/** Why the reader can't write, in words, or null if they can. */
export function chatClosedReason(
  chat: Pick<
    ClassroomMessagesResponse,
    'canSend' | 'canModerate' | 'studentChatEnabled' | 'mutedForYou'
  >,
  live: boolean,
): string | null {
  if (chat.canSend) return null;
  if (!live) return 'The chat is open only while the class is live.';
  if (!chat.canModerate && !chat.studentChatEnabled) {
    return 'The teacher has turned off chat for students.';
  }
  if (chat.mutedForYou) return 'The teacher has turned off chat for you.';
  return 'You can read the chat but not write in it.';
}

/** Whether this browser can share a screen (computers only: phones and tablets can't). */
export function canShareScreen(
  nav: {
    mediaDevices?: { getDisplayMedia?: unknown };
    maxTouchPoints?: number;
    userAgent?: string;
  } = typeof navigator === 'undefined' ? {} : navigator,
): boolean {
  if (typeof nav.mediaDevices?.getDisplayMedia !== 'function') return false;
  return !/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent ?? '');
}
