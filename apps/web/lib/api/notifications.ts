import type {
  NotificationsResponse,
  NotificationView,
  ReadAllResponse,
  UnreadCountResponse,
} from '@dhiyora/types';
import { apiFetch } from './client';

export function fetchNotifications(
  options: { before?: string | null; limit?: number } = {},
): Promise<NotificationsResponse> {
  const params = new URLSearchParams();
  if (options.before) params.set('before', options.before);
  if (options.limit) params.set('limit', String(options.limit));
  const query = params.toString();
  return apiFetch<NotificationsResponse>(`/notifications${query ? `?${query}` : ''}`);
}

export async function fetchUnreadCount(): Promise<number> {
  return (await apiFetch<UnreadCountResponse>('/notifications/unread-count')).count;
}

export async function markNotificationRead(notificationId: string): Promise<NotificationView> {
  return (
    await apiFetch<{ notification: NotificationView }>(
      `/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'POST' },
    )
  ).notification;
}

export function markAllNotificationsRead(): Promise<ReadAllResponse> {
  return apiFetch<ReadAllResponse>('/notifications/read-all', { method: 'POST' });
}

export const notificationKeys = {
  all: ['notifications'] as const,
  unread: ['notifications', 'unread'] as const,
  latest: ['notifications', 'latest'] as const,
  list: ['notifications', 'list'] as const,
};
