import {
  type AuthUser,
  CLASSROOM_CONTROLS_TOPIC,
  type ClassroomControlsEvent,
  type LiveControlsResponse,
  type LiveMuteSource,
  type LiveMyControls,
  type LiveStudentAccess,
  type LiveStudentControls,
  type UpdateStudentAccessRequest,
} from '@dhiyora/types';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { mediaAccessOf } from './live-grants.js';
import { LiveMedia } from './live-media.js';
import { LIVE_MESSAGES } from './live-rules.js';
import { LiveSessionsService } from './live-sessions.service.js';
import type { SessionRow } from './live-views.js';

/** D4: raising and lowering a hand, per student. */
export const HAND_RATE_LIMIT = { limit: 20, ttl: 60_000 };
/** The teacher's controls, per teacher (generous: a class can have 100 students). */
export const CONTROL_RATE_LIMIT = { limit: 120, ttl: 60_000 };

export const CONTROLS_MESSAGES = {
  teacherOnly: 'Only the class’s teacher can do this.',
  studentsOnly: 'Only students raise their hand.',
  notLive: 'Classroom controls work only while the class is live.',
  studentNotFound: 'Student not found in this class',
  blocked: LIVE_MESSAGES.removed,

  unavailable: 'The live class service isn’t responding. Try again in a moment.',
} as const;

const STUDENT_INCLUDE = {
  user: { select: { name: true } },
} satisfies Prisma.LiveSessionParticipantInclude;
type ParticipantRow = Prisma.LiveSessionParticipantGetPayload<{ include: typeof STUDENT_INCLUDE }>;
type Participant = Prisma.LiveSessionParticipantGetPayload<object>;
/** The parts of a session the room messages need (presence passes a smaller row). */
type RoomRef = Pick<SessionRow, 'id' | 'schoolId' | 'status' | 'roomName'> & {
  host: { userId: string };
};

/**
 * Classroom controls (Phase 2.7, Sprint 16, ADR 0019). Every control is checked here and enforced
 * by LiveKit (room permissions, server-side mutes, disconnecting) or by the API (chat, joining).
 * Hiding a button in the page is never what stops anyone.
 *
 * Access is the session's own (LiveSessionsService.view). Only the class's teacher controls;
 * students raise and lower their own hand; administrators can look but not act.
 */
@Injectable()
export class LiveControlsService {
  private readonly logger = new Logger(LiveControlsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: LiveSessionsService,
    private readonly media: LiveMedia,
    private readonly audit: AuditService,
  ) {}

  // ── Reading ──────────────────────────────────────────────────────────

  async controls(actor: AuthUser, sessionId: string): Promise<LiveControlsResponse> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    if (viewerRole === 'student') {
      const mine = await this.participant(row, actor.id);
      return { canControl: false, me: toMe(mine), students: null };
    }
    const rows = await this.prisma.liveSessionParticipant.findMany({
      where: { liveSessionId: row.id, schoolId: row.schoolId, role: 'STUDENT' },
      include: STUDENT_INCLUDE,
    });
    const students = rows
      .map(toStudent)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    return { canControl: viewerRole === 'host', me: null, students };
  }

  // ── Students: raise hand (LIVE-08) ───────────────────────────────────

  async raiseHand(actor: AuthUser, sessionId: string, raised: boolean): Promise<LiveMyControls> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    if (viewerRole !== 'student') throw new ForbiddenException(CONTROLS_MESSAGES.studentsOnly);
    requireLive(row);
    const current = await this.participant(row, actor.id);
    if (current?.blockedAt) throw new ForbiddenException(CONTROLS_MESSAGES.blocked);
    if (Boolean(current?.handRaisedAt) === raised) return toMe(current);

    const updated = await this.prisma.$transaction(async (tx) => {
      const p = await ensureParticipant(tx, row, actor.id);
      const next = await tx.liveSessionParticipant.update({
        where: { id: p.id },
        data: { handRaisedAt: raised ? new Date() : null },
        include: STUDENT_INCLUDE,
      });
      await tx.liveSessionEvent.create({
        data: {
          schoolId: row.schoolId,
          liveSessionId: row.id,
          type: raised ? 'HAND_RAISED' : 'HAND_LOWERED',
          actorId: actor.id,
          data: { userId: actor.id },
        },
      });
      return next;
    });
    await this.tellTeacher(row, updated);
    return toMe(updated);
  }

  /** The teacher lowers a student's hand. */
  async lowerHand(
    actor: AuthUser,
    sessionId: string,
    userId: string,
  ): Promise<LiveStudentControls> {
    const row = await this.hosted(actor, sessionId);
    requireLive(row);
    await this.requireStudent(row, userId);
    const current = await this.participant(row, userId);
    if (!current?.handRaisedAt) return toStudent(await this.ensure(row, userId));
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.liveSessionParticipant.update({
        where: { id: current.id },
        data: { handRaisedAt: null },
        include: STUDENT_INCLUDE,
      });
      await tx.liveSessionEvent.create({
        data: {
          schoolId: row.schoolId,
          liveSessionId: row.id,
          type: 'HAND_LOWERED',
          actorId: actor.id,
          data: { userId },
        },
      });
      return next;
    });
    await this.tellBoth(row, updated);
    return toStudent(updated);
  }

  /** A student's hand goes down when they leave the room (D4). Called by presence. */
  async lowerOnLeave(row: RoomRef, userId: string): Promise<void> {
    const changed = await this.prisma.$transaction(async (tx) => {
      const result = await tx.liveSessionParticipant.updateMany({
        where: { liveSessionId: row.id, userId, handRaisedAt: { not: null } },
        data: { handRaisedAt: null },
      });
      if (result.count === 0) return false;
      await tx.liveSessionEvent.create({
        data: {
          schoolId: row.schoolId,
          liveSessionId: row.id,
          type: 'HAND_LOWERED',
          actorId: userId,
          data: { userId, reason: 'LEFT' },
        },
      });
      return true;
    });
    if (!changed) return;
    const p = await this.prisma.liveSessionParticipant.findUnique({
      where: { liveSessionId_userId: { liveSessionId: row.id, userId } },
      include: STUDENT_INCLUDE,
    });
    if (p) await this.tellTeacher(row, p);
  }

  // ── Teacher: mute (LIVE-09, D1) ──────────────────────────────────────

  /**
   * Turns off a student's microphone or camera on the server. The student may turn it on again
   * (D1); to keep it off, the teacher switches it to "not allowed" (setAccess).
   */
  async mute(
    actor: AuthUser,
    sessionId: string,
    userId: string,
    source: LiveMuteSource,
  ): Promise<void> {
    const row = await this.hosted(actor, sessionId);
    requireLive(row);
    await this.requireStudent(row, userId);
    const muted = await this.mediaCall(() => this.media.mute(row.roomName, userId, source));
    await this.prisma.liveSessionEvent.create({
      data: {
        schoolId: row.schoolId,
        liveSessionId: row.id,
        type: 'PARTICIPANT_MUTED',
        actorId: actor.id,
        data: { userId, source, wasOn: muted },
      },
    });
    if (muted) await this.push(row, { type: 'muted', source }, [userId]);
  }

  /** Turns off every student's microphone. */
  async muteEveryone(actor: AuthUser, sessionId: string): Promise<number> {
    const row = await this.hosted(actor, sessionId);
    requireLive(row);
    const count = await this.mediaCall(() =>
      this.media.muteEveryone(row.roomName, row.host.userId),
    );
    await this.prisma.liveSessionEvent.create({
      data: {
        schoolId: row.schoolId,
        liveSessionId: row.id,
        type: 'PARTICIPANT_MUTED',
        actorId: actor.id,
        data: { everyone: true, source: 'microphone', muted: count },
      },
    });
    if (count > 0) {
      const connected = await this.prisma.liveSessionParticipant.findMany({
        where: { liveSessionId: row.id, role: 'STUDENT', activeSid: { not: null } },
        select: { userId: true },
      });
      await this.push(
        row,
        { type: 'muted', source: 'microphone' },
        connected.map((p) => p.userId),
      );
    }
    return count;
  }

  // ── Teacher: what each student may use (S16-3, S16-5, D2, D5) ─────────

  async setAccess(
    actor: AuthUser,
    sessionId: string,
    userId: string,
    changes: UpdateStudentAccessRequest,
    context: RequestContext,
  ): Promise<LiveStudentControls> {
    const row = await this.hosted(actor, sessionId);
    requireLive(row);
    await this.requireStudent(row, userId);
    const current = await this.ensure(row, userId);
    const before = accessOf(current);
    const after: LiveStudentAccess = { ...before, ...definedOnly(changes) };
    if (sameAccess(before, after)) return toStudent(current);

    // D2: one student at a time may share a screen; allowing one takes it from the others.
    const others =
      after.screenShareAllowed && !before.screenShareAllowed
        ? await this.prisma.liveSessionParticipant.findMany({
            where: {
              liveSessionId: row.id,
              role: 'STUDENT',
              screenShareAllowed: true,
              userId: { not: userId },
            },
            include: STUDENT_INCLUDE,
          })
        : [];

    // LiveKit first: if it can't be reached, nothing changes and the teacher is told.
    await this.mediaCall(async () => {
      for (const other of others) {
        await this.media.setAccess(
          row.roomName,
          other.userId,
          mediaAccessOf({ ...accessOf(other), screenShareAllowed: false }),
        );
      }
      // A device that is switched off is also muted, so it goes quiet at once.
      if (before.microphoneAllowed && !after.microphoneAllowed) {
        await this.media.mute(row.roomName, userId, 'microphone');
      }
      if (before.cameraAllowed && !after.cameraAllowed) {
        await this.media.mute(row.roomName, userId, 'camera');
      }
      await this.media.setAccess(row.roomName, userId, mediaAccessOf(after));
    });

    const { updated, revoked } = await this.prisma.$transaction(async (tx) => {
      const revoked: ParticipantRow[] = [];
      for (const other of others) {
        revoked.push(
          await tx.liveSessionParticipant.update({
            where: { id: other.id },
            data: { screenShareAllowed: false },
            include: STUDENT_INCLUDE,
          }),
        );
        await this.recordAccess(
          tx,
          actor,
          row,
          other.userId,
          accessOf(other),
          {
            ...accessOf(other),
            screenShareAllowed: false,
          },
          context,
        );
      }
      const updated = await tx.liveSessionParticipant.update({
        where: { id: current.id },
        data: after,
        include: STUDENT_INCLUDE,
      });
      await this.recordAccess(tx, actor, row, userId, before, after, context);
      return { updated, revoked };
    });

    for (const p of [...revoked, updated]) await this.tellBoth(row, p);
    return toStudent(updated);
  }

  // ── Teacher: remove and let back in (S16-4, D3) ──────────────────────

  async remove(
    actor: AuthUser,
    sessionId: string,
    userId: string,
    context: RequestContext,
  ): Promise<LiveStudentControls> {
    const row = await this.hosted(actor, sessionId);
    requireLive(row);
    await this.requireStudent(row, userId);
    const current = await this.ensure(row, userId);
    let updated: ParticipantRow = current;
    // Saved first, so they can't join again even if disconnecting them fails below.
    if (!current.blockedAt) {
      const now = new Date();
      updated = await this.prisma.$transaction(async (tx) => {
        const next = await tx.liveSessionParticipant.update({
          where: { id: current.id },
          data: {
            blockedAt: now,
            blockedById: actor.id,
            removedAt: now,
            handRaisedAt: null,
            screenShareAllowed: false,
          },
          include: STUDENT_INCLUDE,
        });
        await tx.liveSessionEvent.create({
          data: {
            schoolId: row.schoolId,
            liveSessionId: row.id,
            type: 'PARTICIPANT_REMOVED',
            actorId: actor.id,
            data: { userId, reason: 'HOST_REMOVED' },
          },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: row.schoolId,
            action: 'live.participant.remove',
            entityType: 'LiveSession',
            entityId: row.id,
            after: { userId, blocked: true },
            context,
          },
          tx,
        );
        return next;
      });
    }
    // Repeating a removal disconnects again (e.g. after LiveKit was unreachable).
    await this.mediaCall(() => this.media.removeParticipant(row.roomName, userId));
    await this.tellTeacher(row, updated);
    return toStudent(updated);
  }

  async readmit(
    actor: AuthUser,
    sessionId: string,
    userId: string,
    context: RequestContext,
  ): Promise<LiveStudentControls> {
    const row = await this.hosted(actor, sessionId);
    requireLive(row);
    await this.requireStudent(row, userId);
    const current = await this.ensure(row, userId);
    if (!current.blockedAt) return toStudent(current);
    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.liveSessionParticipant.updateMany({
        where: { id: current.id, blockedAt: { not: null } },
        data: { blockedAt: null, blockedById: null },
      });
      if (changed.count > 0) {
        await tx.liveSessionEvent.create({
          data: {
            schoolId: row.schoolId,
            liveSessionId: row.id,
            type: 'PARTICIPANT_READMITTED',
            actorId: actor.id,
            data: { userId },
          },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: row.schoolId,
            action: 'live.participant.readmit',
            entityType: 'LiveSession',
            entityId: row.id,
            before: { userId, blocked: true },
            after: { userId, blocked: false },
            context,
          },
          tx,
        );
      }
      return tx.liveSessionParticipant.findUniqueOrThrow({
        where: { id: current.id },
        include: STUDENT_INCLUDE,
      });
    });
    await this.tellTeacher(row, updated);
    return toStudent(updated);
  }

  // ── Used by joining, presence and chat ───────────────────────────────

  /** A student's saved controls in a session, or null if they have none yet. */
  participant(row: Pick<SessionRow, 'id'>, userId: string): Promise<ParticipantRow | null> {
    return this.prisma.liveSessionParticipant.findUnique({
      where: { liveSessionId_userId: { liveSessionId: row.id, userId } },
      include: STUDENT_INCLUDE,
    });
  }

  /**
   * After LiveKit reports a student joined, applies their saved permissions again (a safety net
   * for a pass issued just before the teacher changed them) and updates the teacher's list.
   */
  async afterJoin(row: RoomRef, userId: string): Promise<void> {
    const p = await this.participant(row, userId);
    if (!p || p.role !== 'STUDENT') return;
    const access = mediaAccessOf(accessOf(p));
    const restricted = !access.microphone || !access.camera || access.screenShare;
    if (restricted && this.media.enabled) {
      try {
        await this.media.setAccess(row.roomName, userId, access);
      } catch (error) {
        this.logger.error(`Could not apply permissions in ${row.roomName}: ${String(error)}`);
      }
    }
    await this.tellTeacher(row, p);
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private async hosted(actor: AuthUser, sessionId: string): Promise<SessionRow> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    if (viewerRole !== 'host') throw new ForbiddenException(CONTROLS_MESSAGES.teacherOnly);
    return row;
  }

  /** The person must be an actively enrolled student of this class (never the teacher). */
  private async requireStudent(row: SessionRow, userId: string): Promise<void> {
    if (userId === row.host.userId) throw new NotFoundException(CONTROLS_MESSAGES.studentNotFound);
    const enrolled = await this.prisma.enrollment.count({
      where: {
        classId: row.classId,
        schoolId: row.schoolId,
        status: 'ACTIVE',
        student: { userId },
      },
    });
    if (enrolled === 0) throw new NotFoundException(CONTROLS_MESSAGES.studentNotFound);
  }

  /** The student's row, created with the defaults if the teacher acts before LiveKit reports them. */
  private ensure(row: SessionRow, userId: string): Promise<ParticipantRow> {
    return this.prisma.$transaction(async (tx) => {
      const p = await ensureParticipant(tx, row, userId);
      return tx.liveSessionParticipant.findUniqueOrThrow({
        where: { id: p.id },
        include: STUDENT_INCLUDE,
      });
    });
  }

  private async recordAccess(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    row: SessionRow,
    userId: string,
    before: LiveStudentAccess,
    after: LiveStudentAccess,
    context: RequestContext,
  ): Promise<void> {
    await tx.liveSessionEvent.create({
      data: {
        schoolId: row.schoolId,
        liveSessionId: row.id,
        type: 'PERMISSIONS_CHANGED',
        actorId: actor.id,
        data: { userId, ...after },
      },
    });
    await this.audit.record(
      {
        actorId: actor.id,
        schoolId: row.schoolId,
        action: 'live.participant.access',
        entityType: 'LiveSession',
        entityId: row.id,
        before: { userId, ...before },
        after: { userId, ...after },
        context,
      },
      tx,
    );
  }

  private async mediaCall<T>(call: () => Promise<T>): Promise<T> {
    if (!this.media.enabled) throw new ServiceUnavailableException(CONTROLS_MESSAGES.unavailable);
    try {
      return await call();
    } catch (error) {
      this.logger.error(`LiveKit call failed: ${String(error)}`);
      throw new ServiceUnavailableException(CONTROLS_MESSAGES.unavailable);
    }
  }

  /** The teacher's list changes. */
  private tellTeacher(row: RoomRef, p: ParticipantRow): Promise<void> {
    return this.push(row, { type: 'student', student: toStudent(p) }, [row.host.userId]);
  }

  /** The teacher's list and the student's own controls change. */
  private async tellBoth(row: SessionRow, p: ParticipantRow): Promise<void> {
    await this.tellTeacher(row, p);
    await this.push(row, { type: 'access', me: toMe(p) }, [p.userId]);
  }

  /** Saved already, so a failure here is logged: pages read the saved state when they reconnect. */
  private async push(
    row: Pick<SessionRow, 'status' | 'roomName'>,
    event: ClassroomControlsEvent,
    to: string[],
  ): Promise<void> {
    if (!this.media.enabled || row.status !== 'LIVE' || to.length === 0) return;
    try {
      await this.media.sendToRoom(row.roomName, CLASSROOM_CONTROLS_TOPIC, event, to);
    } catch (error) {
      this.logger.error(`Could not send controls to ${row.roomName}: ${String(error)}`);
    }
  }
}

function requireLive(row: Pick<SessionRow, 'status'>): void {
  if (row.status !== 'LIVE') throw new ConflictException(CONTROLS_MESSAGES.notLive);
}

async function ensureParticipant(
  tx: Prisma.TransactionClient,
  row: Pick<SessionRow, 'id' | 'schoolId'>,
  userId: string,
): Promise<Participant> {
  return tx.liveSessionParticipant.upsert({
    where: { liveSessionId_userId: { liveSessionId: row.id, userId } },
    create: { schoolId: row.schoolId, liveSessionId: row.id, userId, role: 'STUDENT' },
    update: {},
  });
}

function accessOf(p: Participant): LiveStudentAccess {
  return {
    microphoneAllowed: p.microphoneAllowed,
    cameraAllowed: p.cameraAllowed,
    screenShareAllowed: p.screenShareAllowed,
    chatAllowed: p.chatAllowed,
    whiteboardAllowed: p.whiteboardAllowed,
  };
}

function sameAccess(a: LiveStudentAccess, b: LiveStudentAccess): boolean {
  return (
    a.microphoneAllowed === b.microphoneAllowed &&
    a.cameraAllowed === b.cameraAllowed &&
    a.screenShareAllowed === b.screenShareAllowed &&
    a.chatAllowed === b.chatAllowed &&
    a.whiteboardAllowed === b.whiteboardAllowed
  );
}

function definedOnly(changes: UpdateStudentAccessRequest): Partial<LiveStudentAccess> {
  return Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
}

const DEFAULT_ME: LiveMyControls = {
  handRaisedAt: null,
  microphoneAllowed: true,
  cameraAllowed: true,
  screenShareAllowed: false,
  chatAllowed: true,
  whiteboardAllowed: false,
  blocked: false,
};

export function toMe(p: Participant | null): LiveMyControls {
  if (!p) return { ...DEFAULT_ME };
  return {
    ...accessOf(p),
    handRaisedAt: p.handRaisedAt?.toISOString() ?? null,
    blocked: p.blockedAt !== null,
  };
}

function toStudent(p: ParticipantRow): LiveStudentControls {
  return {
    ...toMe(p),
    userId: p.userId,
    name: p.user.name,
    connected: p.activeSid !== null && p.activeSince !== null,
  };
}
