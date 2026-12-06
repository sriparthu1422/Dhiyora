import type {
  LiveSessionActions,
  LiveSessionPhase,
  LiveSessionStatus,
  LiveViewerRole,
} from '@dhiyora/types';

/** The teacher can start a class from 15 minutes before its scheduled time (S13-D3). */
export const START_EARLY_MS = 15 * 60_000;
/** A start time up to a minute old still counts as "now" (time spent filling in the form). */
export const SCHEDULE_GRACE_MS = 60_000;

export const LIVE_MESSAGES = {
  notFound: 'Live class not found',
  notSetUp: 'Live classes are not set up on this server yet.',
  pastStart: 'Choose a start time in the future.',
  notScheduled: 'Only a scheduled live class can be changed.',
  ended: 'This live class has ended.',
  cancelled: 'This live class was cancelled.',
  timePassed: 'The time for this class has passed. Schedule a new one.',
  notLive: 'This live class isn’t live. You can join once the teacher starts it.',
  anotherLive: 'Another live class of this class is running. End it first.',
  archived: 'This class is archived. Restore it to make changes.',
  removed:
    'The teacher removed you from this class. You can join again if the teacher lets you back in.',
} as const;

interface SessionTimes {
  status: LiveSessionStatus;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
}

export function startOpensAt(session: Pick<SessionTimes, 'scheduledStartAt'>): Date {
  return new Date(session.scheduledStartAt.getTime() - START_EARLY_MS);
}

/** Where the session stands now (see LiveSessionPhase). */
export function phaseOf(session: SessionTimes, now: Date): LiveSessionPhase {
  switch (session.status) {
    case 'LIVE':
      return 'live';
    case 'ENDED':
      return 'ended';
    case 'CANCELLED':
      return 'cancelled';
    case 'SCHEDULED':
      if (now > session.scheduledEndAt) return 'missed';
      return now >= startOpensAt(session) ? 'ready' : 'upcoming';
  }
}

/** Why a class cannot be scheduled (or moved) to this time, or null. Lengths are checked by Zod. */
export function scheduleRefusal(start: Date, now: Date): string | null {
  return start.getTime() < now.getTime() - SCHEDULE_GRACE_MS ? LIVE_MESSAGES.pastStart : null;
}

/** Why the teacher cannot start the class now, or null. A live class "starts" again harmlessly. */
export function startRefusal(session: SessionTimes, now: Date): string | null {
  if (session.status === 'ENDED') return LIVE_MESSAGES.ended;
  if (session.status === 'CANCELLED') return LIVE_MESSAGES.cancelled;
  if (session.status === 'LIVE') return null;
  if (now > session.scheduledEndAt) return LIVE_MESSAGES.timePassed;
  if (now < startOpensAt(session)) {
    return `You can start this class from 15 minutes before its start time.`;
  }
  return null;
}

/** What the reader may do now. Every action is checked again by the server when it is used. */
export function actionsFor(
  viewerRole: LiveViewerRole,
  session: SessionTimes,
  now: Date,
  classArchived: boolean,
): LiveSessionActions {
  const none = { edit: false, cancel: false, start: false, end: false, join: false };
  const live = session.status === 'LIVE';
  if (viewerRole === 'administer') return none;
  if (viewerRole === 'student') return { ...none, join: live && !classArchived };
  const scheduled = session.status === 'SCHEDULED';
  return {
    edit: scheduled && !classArchived,
    cancel: scheduled && !classArchived,
    start: scheduled && !classArchived && startRefusal(session, now) === null,
    end: live,
    join: live,
  };
}

/** Seconds between two moments, never negative. */
export function secondsBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));
}
