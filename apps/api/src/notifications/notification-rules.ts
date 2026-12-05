import type { NotificationType, NotificationView } from '@dhiyora/types';

/** What is stored in `Notification.payload`: names as they were when it was sent. */
export interface NotificationPayload {
  classId: string;
  className: string;
  title: string;
  assignmentId?: string;
  quizId?: string;
  /** Due date (assignments) or closing time (quizzes), ISO-8601. */
  dueAt?: string | null;
}

/** Due-soon reminders go out for work due within this window (S10-6). */
export const DUE_SOON_WINDOW_MS = 24 * 60 * 60_000;

/**
 * One notification per user and subject (S10-7), so retries and repeated publishing never send it
 * twice. A new due date or a new return makes a new subject.
 */
export const dedupeKeys = {
  assignmentPublished: (assignmentId: string) => `assignment.published:${assignmentId}`,
  quizPublished: (quizId: string) => `quiz.published:${quizId}`,
  assignmentDueSoon: (assignmentId: string, dueAt: Date) =>
    `assignment.due-soon:${assignmentId}:${dueAt.toISOString()}`,
  assignmentReturned: (submissionId: string, returnedAt: string) =>
    `assignment.returned:${submissionId}:${returnedAt}`,
};

const TITLES: Record<NotificationType, string> = {
  ASSIGNMENT_PUBLISHED: 'New assignment',
  ASSIGNMENT_DUE_SOON: 'Due soon',
  QUIZ_PUBLISHED: 'New quiz',
  ASSIGNMENT_GRADED: 'Work returned',
  CLASS_SCHEDULE_CHANGED: 'Class schedule changed',
  LIVE_CLASS_STARTING: 'Live class starting',
  RECORDING_AVAILABLE: 'Recording available',
};

const MESSAGES: Partial<Record<NotificationType, string>> = {
  ASSIGNMENT_DUE_SOON: 'You haven’t handed it in yet.',
  ASSIGNMENT_GRADED: 'Your teacher has marked it. See your marks and feedback.',
};

interface NotificationRow {
  id: string;
  type: NotificationType;
  payload: unknown;
  createdAt: Date;
  readAt: Date | null;
}

/** The text and link shown to the reader, built on the server from the stored payload. */
export function toNotificationView(row: NotificationRow): NotificationView {
  const payload = asPayload(row.payload);
  const heading = TITLES[row.type];
  const extra = MESSAGES[row.type];
  return {
    id: row.id,
    type: row.type,
    title: payload?.title ? `${heading}: ${payload.title}` : heading,
    message: [payload?.className, extra].filter(Boolean).join(' · '),
    link: payload ? linkOf(row.type, payload) : null,
    dueAt: payload?.dueAt ?? null,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
  };
}

function linkOf(type: NotificationType, payload: NotificationPayload): string | null {
  const klass = `/student/classes/${encodeURIComponent(payload.classId)}`;
  if (type === 'QUIZ_PUBLISHED' && payload.quizId) {
    return `${klass}/quizzes/${encodeURIComponent(payload.quizId)}`;
  }
  if (payload.assignmentId && type.startsWith('ASSIGNMENT_')) {
    return `${klass}/assignments/${encodeURIComponent(payload.assignmentId)}`;
  }
  return null;
}

function asPayload(value: unknown): NotificationPayload | null {
  if (!value || typeof value !== 'object') return null;
  const p = value as Record<string, unknown>;
  if (typeof p.classId !== 'string' || typeof p.title !== 'string') return null;
  return {
    classId: p.classId,
    className: typeof p.className === 'string' ? p.className : '',
    title: p.title,
    assignmentId: typeof p.assignmentId === 'string' ? p.assignmentId : undefined,
    quizId: typeof p.quizId === 'string' ? p.quizId : undefined,
    dueAt: typeof p.dueAt === 'string' ? p.dueAt : null,
  };
}
