import type {
  ClassroomControlsEvent,
  LiveControlsResponse,
  LiveMyControls,
  LiveStudentControls,
} from '@dhiyora/types';

/**
 * Plain helpers for the classroom controls (Sprint 16, ADR 0019). The API saves every change and
 * sends it into the LiveKit room only to the people concerned; the page applies what arrives to
 * the controls it read. What a student may publish is enforced by LiveKit, not by these helpers.
 */

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isTime = (v: unknown): v is string | null => v === null || typeof v === 'string';

function isMe(value: unknown): value is LiveMyControls {
  if (!value || typeof value !== 'object') return false;
  const m = value as Record<string, unknown>;
  return (
    isTime(m.handRaisedAt) &&
    isBool(m.microphoneAllowed) &&
    isBool(m.cameraAllowed) &&
    isBool(m.screenShareAllowed) &&
    isBool(m.chatAllowed) &&
    isBool(m.whiteboardAllowed) &&
    isBool(m.blocked)
  );
}

function isStudent(value: unknown): value is LiveStudentControls {
  if (!isMe(value)) return false;
  const s = value as unknown as Record<string, unknown>;
  return typeof s.userId === 'string' && typeof s.name === 'string' && isBool(s.connected);
}

/** Reads a controls event from the room; anything not exactly as the API sends it is null. */
export function parseControlsEvent(payload: Uint8Array): ClassroomControlsEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const event = value as Record<string, unknown>;
  switch (event.type) {
    case 'student':
      return isStudent(event.student) ? { type: 'student', student: event.student } : null;
    case 'access':
      return isMe(event.me) ? { type: 'access', me: event.me } : null;
    case 'muted':
      return event.source === 'microphone' || event.source === 'camera'
        ? { type: 'muted', source: event.source }
        : null;
    default:
      return null;
  }
}

const byName = (a: LiveStudentControls, b: LiveStudentControls) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** The teacher's list with one student added or replaced. */
export function withStudent(
  data: LiveControlsResponse,
  student: LiveStudentControls,
): LiveControlsResponse {
  if (!data.students) return data;
  const others = data.students.filter((s) => s.userId !== student.userId);
  return { ...data, students: [...others, student].sort(byName) };
}

/** The controls as the page holds them, after an event from the room. */
export function applyControlsEvent(
  data: LiveControlsResponse,
  event: ClassroomControlsEvent,
): LiveControlsResponse {
  switch (event.type) {
    case 'student':
      return withStudent(data, event.student);
    case 'access':
      return data.me ? { ...data, me: event.me } : data;
    case 'muted':
      return data;
  }
}

/** Raised hands, first raised first (LIVE-08). Removed students are not waiting. */
export function raisedHands(students: LiveStudentControls[] | null): LiveStudentControls[] {
  return (students ?? [])
    .filter((s) => s.handRaisedAt && !s.blocked)
    .sort((a, b) => a.handRaisedAt!.localeCompare(b.handRaisedAt!));
}

/** Students the teacher removed from this session (D3), by name. */
export function removedStudents(students: LiveStudentControls[] | null): LiveStudentControls[] {
  return (students ?? []).filter((s) => s.blocked);
}

/** What the student is told when the teacher has switched something off for them. */
export function lockedText(me: LiveMyControls | null): string | null {
  if (!me) return null;
  const off = [!me.microphoneAllowed && 'microphone', !me.cameraAllowed && 'camera'].filter(
    Boolean,
  ) as string[];
  if (off.length === 0) return null;
  return `The teacher has turned off your ${off.join(' and ')}.`;
}
