import type { LiveParticipantView, LiveSessionSummary, LiveViewerRole } from '@dhiyora/types';
import type { Prisma } from '../generated/prisma/client.js';
import { actionsFor, phaseOf, secondsBetween, startOpensAt } from './live-rules.js';

export const SESSION_INCLUDE = {
  class: {
    select: {
      id: true,
      name: true,
      archivedAt: true,
      teacher: { select: { userId: true } },
    },
  },
  host: { select: { userId: true, user: { select: { name: true } } } },
} satisfies Prisma.LiveSessionInclude;

export type SessionRow = Prisma.LiveSessionGetPayload<{ include: typeof SESSION_INCLUDE }>;

type ParticipantRow = Prisma.LiveSessionParticipantGetPayload<{
  include: { user: { select: { name: true } } };
}>;

export function toSummary(
  row: SessionRow,
  viewerRole: LiveViewerRole,
  now: Date,
): LiveSessionSummary {
  return {
    id: row.id,
    classId: row.classId,
    className: row.class.name,
    title: row.title,
    description: row.description,
    hostName: row.host.user.name,
    scheduledStartAt: row.scheduledStartAt.toISOString(),
    scheduledEndAt: row.scheduledEndAt.toISOString(),
    status: row.status,
    phase: phaseOf(row, now),
    startedAt: row.startedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    endReason: row.endReason,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    startOpensAt: startOpensAt(row).toISOString(),
    viewerRole,
    actions: actionsFor(viewerRole, row, now, row.class.archivedAt !== null),
  };
}

export function toParticipant(row: ParticipantRow, now: Date): LiveParticipantView {
  const connected = row.activeSid !== null && row.activeSince !== null;
  return {
    userId: row.userId,
    name: row.user.name,
    role: row.role,
    connected,
    firstJoinedAt: row.firstJoinedAt?.toISOString() ?? null,
    lastLeftAt: row.lastLeftAt?.toISOString() ?? null,
    totalSeconds: row.totalSeconds + (connected ? secondsBetween(row.activeSince!, now) : 0),
    joinCount: row.joinCount,
    removedAt: row.removedAt?.toISOString() ?? null,
  };
}

/** Teacher first, then by name. */
export function byRoleThenName(a: LiveParticipantView, b: LiveParticipantView): number {
  if (a.role !== b.role) return a.role === 'HOST' ? -1 : 1;
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
}
