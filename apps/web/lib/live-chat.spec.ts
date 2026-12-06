import type { ClassroomMessagesResponse, ClassroomMessageView } from '@dhiyora/types';
import { describe, expect, it } from 'vitest';
import {
  applyChatEvent,
  canShareScreen,
  chatClosedReason,
  mergeMessages,
  parseChatEvent,
  withChatAllowed,
} from './live-chat';

const msg = (id: string, at: string, extra: Partial<ClassroomMessageView> = {}) =>
  ({
    id,
    liveSessionId: 's1',
    senderId: 'u1',
    senderName: 'Asha',
    senderRole: 'STUDENT',
    body: `text ${id}`,
    createdAt: at,
    removed: false,
    ...extra,
  }) satisfies ClassroomMessageView;

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

const chat = (extra: Partial<ClassroomMessagesResponse> = {}): ClassroomMessagesResponse => ({
  messages: [],
  studentChatEnabled: true,
  canSend: true,
  canModerate: false,
  mutedForYou: false,
  ...extra,
});

describe('classroom chat helpers (Sprint 15)', () => {
  it('merges messages oldest first, once each', () => {
    const a = msg('a', '2026-12-06T10:00:00.000Z');
    const b = msg('b', '2026-12-06T10:01:00.000Z');
    const c = msg('c', '2026-12-06T10:01:00.000Z');
    expect(mergeMessages([b], [a, c, b]).map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps a removal when an older copy of the message arrives', () => {
    const removed = msg('a', '2026-12-06T10:00:00.000Z', { removed: true, body: null });
    expect(mergeMessages([removed], [msg('a', '2026-12-06T10:00:00.000Z')])[0]).toEqual(removed);
  });

  it('reads only the three event shapes the API sends', () => {
    const m = msg('a', '2026-12-06T10:00:00.000Z');
    expect(parseChatEvent(bytes({ type: 'message', message: m }))).toEqual({
      type: 'message',
      message: m,
    });
    expect(parseChatEvent(bytes({ type: 'removed', messageId: 'a' }))).toEqual({
      type: 'removed',
      messageId: 'a',
    });
    expect(parseChatEvent(bytes({ type: 'settings', studentChatEnabled: false }))).toEqual({
      type: 'settings',
      studentChatEnabled: false,
    });
    expect(parseChatEvent(new TextEncoder().encode('{nope'))).toBeNull();
    expect(
      parseChatEvent(bytes({ type: 'message', message: { ...m, senderRole: 'ADMIN' } })),
    ).toBeNull();
    expect(parseChatEvent(bytes({ type: 'message', message: { ...m, body: 7 } }))).toBeNull();
    expect(parseChatEvent(bytes({ type: 'removed' }))).toBeNull();
    expect(parseChatEvent(bytes({ type: 'settings', studentChatEnabled: 'no' }))).toBeNull();
    expect(parseChatEvent(bytes({ type: 'other' }))).toBeNull();
    expect(parseChatEvent(bytes(null))).toBeNull();
  });

  it('applies messages, removals and settings to the chat', () => {
    const a = msg('a', '2026-12-06T10:00:00.000Z');
    let state = applyChatEvent(chat(), { type: 'message', message: a }, 's1');
    expect(state.messages).toEqual([a]);
    // A message of another session is ignored.
    expect(
      applyChatEvent(
        state,
        { type: 'message', message: { ...a, id: 'x', liveSessionId: 's2' } },
        's1',
      ).messages,
    ).toHaveLength(1);
    state = applyChatEvent(state, { type: 'removed', messageId: 'a' }, 's1');
    expect(state.messages[0]).toMatchObject({ removed: true, body: null });

    const off = applyChatEvent(state, { type: 'settings', studentChatEnabled: false }, 's1');
    expect(off).toMatchObject({ studentChatEnabled: false, canSend: false });
    // The teacher keeps writing when student chat is off.
    const teacher = applyChatEvent(
      chat({ canModerate: true }),
      { type: 'settings', studentChatEnabled: false },
      's1',
    );
    expect(teacher.canSend).toBe(true);
  });

  it('explains why the reader cannot write', () => {
    expect(chatClosedReason(chat(), true)).toBeNull();
    expect(chatClosedReason(chat({ canSend: false }), false)).toBe(
      'The chat is open only while the class is live.',
    );
    expect(chatClosedReason(chat({ canSend: false, studentChatEnabled: false }), true)).toBe(
      'The teacher has turned off chat for students.',
    );
    expect(chatClosedReason(chat({ canSend: false }), true)).toBe(
      'You can read the chat but not write in it.',
    );
  });

  it('keeps one student’s chat off when the teacher turns class chat back on (Sprint 16)', () => {
    const muted = withChatAllowed(chat(), false);
    expect(muted).toMatchObject({ mutedForYou: true, canSend: false });
    expect(chatClosedReason(muted, true)).toBe('The teacher has turned off chat for you.');
    const classBackOn = applyChatEvent(
      { ...muted, studentChatEnabled: false },
      { type: 'settings', studentChatEnabled: true },
      's1',
    );
    expect(classBackOn.canSend).toBe(false);
    expect(withChatAllowed(muted, true)).toMatchObject({ mutedForYou: false, canSend: true });
    // The class-wide message wins while chat is off for everyone.
    expect(chatClosedReason({ ...muted, studentChatEnabled: false }, true)).toBe(
      'The teacher has turned off chat for students.',
    );
    // The teacher is never muted.
    const teacher = chat({ canModerate: true });
    expect(withChatAllowed(teacher, false)).toBe(teacher);
  });

  it('offers screen sharing on computers only', () => {
    const desktop = { mediaDevices: { getDisplayMedia: () => undefined }, userAgent: 'Windows' };
    expect(canShareScreen(desktop)).toBe(true);
    expect(
      canShareScreen({ ...desktop, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18)' }),
    ).toBe(false);
    expect(
      canShareScreen({ ...desktop, userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile' }),
    ).toBe(false);
    expect(canShareScreen({ mediaDevices: {}, userAgent: 'Windows' })).toBe(false);
    expect(canShareScreen({})).toBe(false);
  });
});
