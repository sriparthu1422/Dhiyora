'use client';

import type { LiveSessionPhase, LiveSessionSummary } from '@dhiyora/types';
import { Badge } from '@dhiyora/ui';
import { dateTime } from '../assignments/shared';

export { dateTime };

const PHASES = {
  upcoming: ['Upcoming', 'secondary'],
  ready: ['Starting soon', 'info'],
  live: ['Live now', 'success'],
  ended: ['Ended', 'secondary'],
  cancelled: ['Cancelled', 'warning'],
  missed: ['Not held', 'warning'],
} as const satisfies Record<LiveSessionPhase, readonly [string, string]>;

export function PhaseBadge({ phase }: { phase: LiveSessionPhase }) {
  const [label, variant] = PHASES[phase];
  return (
    <Badge variant={variant} data-testid="live-phase">
      {label}
    </Badge>
  );
}

/** Length in minutes from the scheduled start and end. */
export function durationOf(
  session: Pick<LiveSessionSummary, 'scheduledStartAt' | 'scheduledEndAt'>,
) {
  return Math.round(
    (new Date(session.scheduledEndAt).getTime() - new Date(session.scheduledStartAt).getTime()) /
      60_000,
  );
}

/** "10 Dec 2026, 10:00 · 45 min" */
export function SessionTime({ session }: { session: LiveSessionSummary }) {
  return (
    <span>
      {dateTime(session.scheduledStartAt)} · {durationOf(session)} min
    </span>
  );
}

export const roomHref = (role: 'teacher' | 'student', sessionId: string) =>
  `/${role}/live-classes/${encodeURIComponent(sessionId)}`;
