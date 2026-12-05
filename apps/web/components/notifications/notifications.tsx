'use client';

import type { NotificationType, NotificationView } from '@dhiyora/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  cn,
} from '@dhiyora/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellIcon,
  CheckCheckIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  ClockIcon,
  GraduationCapIcon,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  notificationKeys,
} from '@/lib/api/notifications';
import { agoText } from '@/lib/attendance';
import type { DashboardRole } from '@/lib/navigation';
import { dateTime } from '../assignments/shared';

/** S10-8: the bell checks for new notifications every minute and when you come back to the tab. */
const POLL_MS = 60_000;

const ICONS: Partial<Record<NotificationType, LucideIcon>> = {
  ASSIGNMENT_PUBLISHED: ClipboardListIcon,
  ASSIGNMENT_DUE_SOON: ClockIcon,
  QUIZ_PUBLISHED: ClipboardCheckIcon,
  ASSIGNMENT_GRADED: GraduationCapIcon,
};

const notificationsPath = (role: DashboardRole) => `/${role}/notifications`;

function dueLabel(n: NotificationView): string | null {
  if (!n.dueAt) return null;
  return `${n.type === 'QUIZ_PUBLISHED' ? 'Closes' : 'Due'} ${dateTime(n.dueAt)}`;
}

function useNotificationActions() {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  const markRead = useMutation({ mutationFn: markNotificationRead, onSuccess: refresh });
  const markAll = useMutation({ mutationFn: markAllNotificationsRead, onSuccess: refresh });
  return { markRead, markAll };
}

// ── Bell (top bar) ─────────────────────────────────────────────────────

export function NotificationBell({ role }: { role: DashboardRole }) {
  const [open, setOpen] = useState(false);
  const unread = useQuery({
    queryKey: notificationKeys.unread,
    queryFn: fetchUnreadCount,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
  });
  const latest = useQuery({
    queryKey: notificationKeys.latest,
    queryFn: () => fetchNotifications({ limit: 10 }),
    enabled: open,
  });
  const { markRead, markAll } = useNotificationActions();
  const count = unread.data ?? 0;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
          data-testid="notification-bell"
        >
          <BellIcon aria-hidden />
          {count > 0 && (
            <span
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
              data-testid="unread-count"
            >
              {count > 9 ? '9+' : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span className="font-semibold text-foreground">Notifications</span>
          {count > 0 && (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              disabled={markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              Mark all as read
            </Button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {latest.isPending ? (
          <LoadingState label="Loading…" className="py-6" />
        ) : latest.isError ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">Couldn’t load notifications.</p>
        ) : latest.data.notifications.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            You’re all caught up.
          </p>
        ) : (
          <div className="max-h-96 overflow-y-auto" data-testid="notification-menu">
            {latest.data.notifications.map((n) => (
              <DropdownMenuItem
                key={n.id}
                asChild={n.link !== null}
                className="items-start"
                onSelect={() => {
                  if (!n.readAt) markRead.mutate(n.id);
                }}
              >
                {n.link ? (
                  <Link href={n.link}>
                    <NotificationLine notification={n} compact />
                  </Link>
                ) : (
                  <NotificationLine notification={n} compact />
                )}
              </DropdownMenuItem>
            ))}
          </div>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="justify-center font-medium">
          <Link href={notificationsPath(role)}>See all notifications</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NotificationLine({
  notification: n,
  compact = false,
}: {
  notification: NotificationView;
  compact?: boolean;
}) {
  const Icon = ICONS[n.type] ?? BellIcon;
  const due = dueLabel(n);
  return (
    <div className="flex w-full items-start gap-3" data-testid="notification">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div
          className={cn('break-words text-foreground', !n.readAt && 'font-semibold')}
          data-testid="notification-title"
        >
          {n.title}
        </div>
        {n.message && (
          <div className={cn('text-muted-foreground', compact ? 'text-xs' : 'text-sm')}>
            {n.message}
          </div>
        )}
        <div className="text-xs text-muted-foreground">
          {due ? `${due} · ` : ''}
          {agoText(n.createdAt)}
        </div>
      </div>
      {!n.readAt && (
        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />
      )}
    </div>
  );
}

// ── Notifications page ─────────────────────────────────────────────────

/** Dashboard → Notifications: everything, newest first, with read status (NOT-02). */
export function NotificationsPage() {
  const list = useInfiniteQuery({
    queryKey: notificationKeys.list,
    queryFn: ({ pageParam }) => fetchNotifications({ before: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const { markRead, markAll } = useNotificationActions();
  const unread = list.data?.pages[0]?.unreadCount ?? 0;
  const items = list.data?.pages.flatMap((p) => p.notifications) ?? [];

  return (
    <>
      <PageHeader
        title="Notifications"
        description="New work, reminders and returned work from your classes."
        actions={
          unread > 0 ? (
            <Button variant="outline" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
              <CheckCheckIcon aria-hidden /> Mark all as read
            </Button>
          ) : undefined
        }
      />
      {list.isPending ? (
        <LoadingState label="Loading notifications…" />
      ) : list.isError ? (
        <ErrorState onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<BellIcon aria-hidden />}
          title="No notifications yet"
          description="You’ll hear here about new assignments and quizzes, reminders and returned work."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <p className="px-4 pt-4 text-sm text-muted-foreground" data-testid="unread-summary">
              {unread === 0 ? 'All read' : `${unread} unread`}
            </p>
            <ul className="divide-y divide-border" data-testid="notification-list">
              {items.map((n) => (
                <li key={n.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <NotificationLine notification={n} />
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {n.link && (
                      <Button asChild size="sm" variant="outline">
                        <Link
                          href={n.link}
                          onClick={() => {
                            if (!n.readAt) markRead.mutate(n.id);
                          }}
                        >
                          Open
                        </Link>
                      </Button>
                    )}
                    {!n.readAt && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={markRead.isPending}
                        onClick={() => markRead.mutate(n.id)}
                      >
                        Mark as read
                      </Button>
                    )}
                    {n.readAt && <Badge variant="secondary">Read</Badge>}
                  </div>
                </li>
              ))}
            </ul>
            {list.hasNextPage && (
              <div className="p-4">
                <Button
                  variant="outline"
                  disabled={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                >
                  {list.isFetchingNextPage ? 'Loading…' : 'Show older'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
