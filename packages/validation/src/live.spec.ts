import { describe, expect, it } from 'vitest';
import {
  CHAT_MESSAGE_MAX_LENGTH,
  liveFormSchema,
  muteParticipantSchema,
  raiseHandSchema,
  scheduleLiveSessionSchema,
  sendClassroomMessageSchema,
  updateClassroomChatSchema,
  updateLiveSessionSchema,
  updateStudentAccessSchema,
  updateWhiteboardSchema,
  checkWhiteboardImage,
} from './live.js';

const valid = {
  title: 'Algebra review',
  scheduledStartAt: '2026-12-10T10:00:00+05:30',
  durationMinutes: 45,
};

describe('scheduleLiveSessionSchema', () => {
  it('accepts a title, a start time with offset and a length', () => {
    expect(scheduleLiveSessionSchema.parse({ ...valid, title: '  Algebra review ' }).title).toBe(
      'Algebra review',
    );
  });

  it.each([
    ['an empty title', { ...valid, title: '   ' }],
    ['a start time without an offset', { ...valid, scheduledStartAt: '2026-12-10T10:00:00' }],
    ['a length under 5 minutes', { ...valid, durationMinutes: 4 }],
    ['a length over 4 hours (S13-D3)', { ...valid, durationMinutes: 241 }],
    ['part minutes', { ...valid, durationMinutes: 30.5 }],
    ['a long description', { ...valid, description: 'x'.repeat(2001) }],
  ])('rejects %s', (_case, input) => {
    expect(scheduleLiveSessionSchema.safeParse(input).success).toBe(false);
  });

  it('allows exactly 4 hours', () => {
    expect(scheduleLiveSessionSchema.safeParse({ ...valid, durationMinutes: 240 }).success).toBe(
      true,
    );
  });
});

describe('updateLiveSessionSchema', () => {
  it('accepts a single change', () => {
    expect(updateLiveSessionSchema.safeParse({ durationMinutes: 60 }).success).toBe(true);
  });

  it('rejects an empty change', () => {
    expect(updateLiveSessionSchema.safeParse({}).success).toBe(false);
  });
});

describe('liveFormSchema', () => {
  const form = {
    title: 'Revision',
    description: '',
    startsAt: '2026-12-10T10:00',
    durationMinutes: '45',
  };
  it('accepts the form as typed', () => {
    expect(liveFormSchema.safeParse(form).success).toBe(true);
  });
  it.each(['', '4', '241', '30.5', 'abc'])('rejects the length "%s"', (durationMinutes) => {
    expect(liveFormSchema.safeParse({ ...form, durationMinutes }).success).toBe(false);
  });
  it('needs a date and time', () => {
    expect(liveFormSchema.safeParse({ ...form, startsAt: '' }).success).toBe(false);
  });
});

describe('sendClassroomMessageSchema (Sprint 15)', () => {
  it('keeps plain text, trimmed, with its line breaks', () => {
    expect(sendClassroomMessageSchema.parse({ body: '  Hello\nclass  ' }).body).toBe(
      'Hello\nclass',
    );
  });

  it('keeps HTML as text (it is never rendered as HTML)', () => {
    const body = '<img src=x onerror="alert(1)">';
    expect(sendClassroomMessageSchema.parse({ body }).body).toBe(body);
  });

  it('removes control characters other than new lines', () => {
    expect(sendClassroomMessageSchema.parse({ body: 'a\u0000b\u0007c\r\nd' }).body).toBe('abc\nd');
  });

  it.each([
    ['an empty message', { body: '   ' }],
    ['only control characters', { body: '\u0001\u0002' }],
    ['a message that is too long', { body: 'x'.repeat(CHAT_MESSAGE_MAX_LENGTH + 1) }],
    ['no body', {}],
    ['a number', { body: 7 }],
  ])('refuses %s', (_label, value) => {
    expect(sendClassroomMessageSchema.safeParse(value).success).toBe(false);
  });

  it('accepts exactly the longest message', () => {
    const body = 'x'.repeat(CHAT_MESSAGE_MAX_LENGTH);
    expect(sendClassroomMessageSchema.parse({ body }).body).toHaveLength(CHAT_MESSAGE_MAX_LENGTH);
  });
});

describe('updateClassroomChatSchema (Sprint 15)', () => {
  it('accepts on or off only', () => {
    expect(updateClassroomChatSchema.parse({ studentChatEnabled: false })).toEqual({
      studentChatEnabled: false,
    });
    expect(updateClassroomChatSchema.safeParse({ studentChatEnabled: 'no' }).success).toBe(false);
    expect(updateClassroomChatSchema.safeParse({}).success).toBe(false);
    expect(
      updateClassroomChatSchema.safeParse({ studentChatEnabled: true, extra: 1 }).success,
    ).toBe(false);
  });
});

describe('classroom controls schemas (Sprint 16)', () => {
  it('raises or lowers a hand with a strict yes or no', () => {
    expect(raiseHandSchema.parse({ raised: true })).toEqual({ raised: true });
    expect(raiseHandSchema.safeParse({ raised: 'yes' }).success).toBe(false);
    expect(raiseHandSchema.safeParse({}).success).toBe(false);
    expect(raiseHandSchema.safeParse({ raised: true, userId: 'x' }).success).toBe(false);
  });

  it('mutes a microphone or a camera only', () => {
    expect(muteParticipantSchema.parse({ source: 'camera' })).toEqual({ source: 'camera' });
    expect(muteParticipantSchema.safeParse({ source: 'screen' }).success).toBe(false);
    expect(muteParticipantSchema.safeParse({}).success).toBe(false);
  });

  it('changes at least one permission, with nothing else', () => {
    expect(updateStudentAccessSchema.parse({ microphoneAllowed: false })).toEqual({
      microphoneAllowed: false,
    });
    expect(
      updateStudentAccessSchema.parse({ screenShareAllowed: true, chatAllowed: false }),
    ).toEqual({ screenShareAllowed: true, chatAllowed: false });
    expect(updateStudentAccessSchema.safeParse({}).success).toBe(false);
    expect(updateStudentAccessSchema.safeParse({ cameraAllowed: 1 }).success).toBe(false);
    expect(updateStudentAccessSchema.safeParse({ blocked: true }).success).toBe(false);
  });

  it('accepts the whiteboard permission (Sprint 17)', () => {
    expect(updateStudentAccessSchema.parse({ whiteboardAllowed: true })).toEqual({
      whiteboardAllowed: true,
    });
    expect(updateStudentAccessSchema.safeParse({ whiteboardAllowed: 'yes' }).success).toBe(false);
  });
});

describe('updateWhiteboardSchema', () => {
  it('accepts only "everyone can draw" on or off', () => {
    expect(updateWhiteboardSchema.parse({ studentsCanDraw: true })).toEqual({
      studentsCanDraw: true,
    });
    expect(updateWhiteboardSchema.safeParse({}).success).toBe(false);
    expect(updateWhiteboardSchema.safeParse({ studentsCanDraw: 'on' }).success).toBe(false);
    expect(updateWhiteboardSchema.safeParse({ studentsCanDraw: true, epoch: 2 }).success).toBe(
      false,
    );
  });
});

describe('checkWhiteboardImage', () => {
  it('allows PNG, JPEG and WebP images up to 5 MB', () => {
    expect(checkWhiteboardImage({ name: 'diagram.PNG', size: 1000 })).toBeNull();
    expect(checkWhiteboardImage({ name: 'photo.jpeg', size: 5 * 1024 * 1024 })).toBeNull();
    expect(checkWhiteboardImage({ name: 'map.webp', size: 10 })).toBeNull();
  });

  it.each([
    ['a GIF', { name: 'a.gif', size: 10 }, 'Use a PNG, JPEG or WebP image.'],
    ['an SVG', { name: 'a.svg', size: 10 }, 'Use a PNG, JPEG or WebP image.'],
    ['no extension', { name: 'png', size: 10 }, 'Use a PNG, JPEG or WebP image.'],
    ['an empty file', { name: 'a.png', size: 0 }, 'This file is empty.'],
    [
      'a file over 5 MB',
      { name: 'a.png', size: 5 * 1024 * 1024 + 1 },
      'An image for the whiteboard can be at most 5 MB.',
    ],
  ])('refuses %s', (_case, file, message) => {
    expect(checkWhiteboardImage(file)).toBe(message);
  });
});
