import type { LiveControlsResponse, LiveMyControls, LiveStudentControls } from '@dhiyora/types';
import { describe, expect, it } from 'vitest';
import {
  applyControlsEvent,
  lockedText,
  parseControlsEvent,
  raisedHands,
  removedStudents,
  withStudent,
} from './live-controls';

const me = (extra: Partial<LiveMyControls> = {}): LiveMyControls => ({
  handRaisedAt: null,
  microphoneAllowed: true,
  cameraAllowed: true,
  screenShareAllowed: false,
  chatAllowed: true,
  whiteboardAllowed: false,
  blocked: false,
  ...extra,
});

const student = (
  userId: string,
  name: string,
  extra: Partial<LiveStudentControls> = {},
): LiveStudentControls => ({ ...me(), userId, name, connected: true, ...extra });

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe('classroom controls helpers (Sprint 16)', () => {
  it('reads only the three event shapes the API sends', () => {
    const s = student('u1', 'Asha');
    expect(parseControlsEvent(bytes({ type: 'student', student: s }))).toEqual({
      type: 'student',
      student: s,
    });
    expect(parseControlsEvent(bytes({ type: 'access', me: me() }))).toEqual({
      type: 'access',
      me: me(),
    });
    expect(parseControlsEvent(bytes({ type: 'muted', source: 'camera' }))).toEqual({
      type: 'muted',
      source: 'camera',
    });
    expect(parseControlsEvent(bytes({ type: 'muted', source: 'screen' }))).toBeNull();
    expect(
      parseControlsEvent(bytes({ type: 'access', me: { ...me(), blocked: 'no' } })),
    ).toBeNull();
    expect(parseControlsEvent(bytes({ type: 'student', student: { ...s, userId: 1 } }))).toBeNull();
    expect(parseControlsEvent(bytes({ type: 'other' }))).toBeNull();
    expect(parseControlsEvent(new TextEncoder().encode('{nope'))).toBeNull();
    expect(parseControlsEvent(bytes(null))).toBeNull();
  });

  it('applies student updates for the teacher and access updates for the student', () => {
    const teacherView: LiveControlsResponse = {
      canControl: true,
      me: null,
      students: [student('u2', 'Chen')],
    };
    const raised = student('u1', 'asha', { handRaisedAt: '2026-12-06T10:00:00.000Z' });
    const after = applyControlsEvent(teacherView, { type: 'student', student: raised });
    expect(after.students?.map((s) => s.userId)).toEqual(['u1', 'u2']); // by name
    expect(withStudent(after, { ...raised, handRaisedAt: null }).students).toHaveLength(2);

    const studentView: LiveControlsResponse = { canControl: false, me: me(), students: null };
    const locked = applyControlsEvent(studentView, {
      type: 'access',
      me: me({ microphoneAllowed: false }),
    });
    expect(locked.me?.microphoneAllowed).toBe(false);
    // A student never builds a list of others, and the teacher has no "me".
    expect(applyControlsEvent(studentView, { type: 'student', student: raised })).toBe(studentView);
    expect(applyControlsEvent(teacherView, { type: 'access', me: me() })).toBe(teacherView);
  });

  it('lists raised hands, first raised first, and removed students', () => {
    const list = [
      student('u1', 'Asha', { handRaisedAt: '2026-12-06T10:02:00.000Z' }),
      student('u2', 'Chen', { handRaisedAt: '2026-12-06T10:01:00.000Z' }),
      student('u3', 'Dev'),
      student('u4', 'Esha', { handRaisedAt: '2026-12-06T10:00:00.000Z', blocked: true }),
    ];
    expect(raisedHands(list).map((s) => s.name)).toEqual(['Chen', 'Asha']);
    expect(removedStudents(list).map((s) => s.name)).toEqual(['Esha']);
    expect(raisedHands(null)).toEqual([]);
  });

  it('tells a student what the teacher switched off', () => {
    expect(lockedText(me())).toBeNull();
    expect(lockedText(null)).toBeNull();
    expect(lockedText(me({ microphoneAllowed: false }))).toBe(
      'The teacher has turned off your microphone.',
    );
    expect(lockedText(me({ microphoneAllowed: false, cameraAllowed: false }))).toBe(
      'The teacher has turned off your microphone and camera.',
    );
  });
});
