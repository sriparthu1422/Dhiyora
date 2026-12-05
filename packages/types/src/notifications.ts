/**
 * In-app notifications (Sprint 10, Phase 1.11). Contracts for /api/notifications….
 */

export type NotificationType =
  | 'ASSIGNMENT_PUBLISHED'
  | 'ASSIGNMENT_DUE_SOON'
  | 'QUIZ_PUBLISHED'
  | 'ASSIGNMENT_GRADED'
  | 'CLASS_SCHEDULE_CHANGED'
  | 'LIVE_CLASS_STARTING'
  | 'RECORDING_AVAILABLE';

export interface NotificationView {
  id: string;
  type: NotificationType;
  /** e.g. "New assignment: Plant cells". */
  title: string;
  /** e.g. the class name. */
  message: string;
  /** Page to open, or null. */
  link: string | null;
  /** Due date (assignments) or closing time (quizzes), shown in the reader's local time. */
  dueAt: string | null;
  createdAt: string;
  readAt: string | null;
}

/** GET /api/notifications?before=<id>&limit=20 — your own notifications, newest first. */
export interface NotificationsResponse {
  notifications: NotificationView[];
  /** Pass as `before` to load older ones; null when there are no more. */
  nextCursor: string | null;
  unreadCount: number;
}

/** GET /api/notifications/unread-count */
export interface UnreadCountResponse {
  count: number;
}

/** POST /api/notifications/read-all */
export interface ReadAllResponse {
  updated: number;
}
