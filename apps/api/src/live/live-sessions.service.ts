import { randomUUID } from 'node:crypto';
import type {
  AuthUser,
  JoinLiveSessionResponse,
  LiveSessionDetail,
  LiveSessionsResponse,
  LiveViewerRole,
  ScheduleLiveSessionRequest,
  UpdateLiveSessionRequest,
} from '@dhiyora/types';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { can, hasSchoolRole } from '../access/permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { ClassAccessService } from '../classes/class-access.service.js';
import { DomainEvents } from '../events/domain-events.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type MediaAccess, mediaAccessOf, roomNameFor } from './live-grants.js';
import { LiveMedia } from './live-media.js';
import { closeOpenConnections } from './live-presence.js';
import { LIVE_MESSAGES, scheduleRefusal, startRefusal } from './live-rules.js';
import {
  byRoleThenName,
  SESSION_INCLUDE,
  type SessionRow,
  toParticipant,
  toSummary,
} from './live-views.js';

const PAST_LIMIT = 30;
const ORDER_SOONEST = [{ scheduledStartAt: 'asc' }, { id: 'asc' }] as const;
const ORDER_LATEST = [{ scheduledStartAt: 'desc' }, { id: 'desc' }] as const;

interface Viewing {
  row: SessionRow;
  viewerRole: LiveViewerRole;
}

/**
 * Live classes (Phases 2.1 to 2.3, ADR 0016). Every check is made on the server:
 * - the class's own teacher (holding `live.manage` in its school) schedules, starts and ends;
 * - school administrators view only (S13-D4);
 * - students with an active enrollment (holding `live.join`) see the class's sessions and join
 *   while one is live;
 * - anyone else gets "Live class not found", so sessions of other schools cannot be discovered.
 */
@Injectable()
export class LiveSessionsService {
  private readonly logger = new Logger(LiveSessionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly classes: ClassAccessService,
    private readonly media: LiveMedia,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  // ── Viewing ──────────────────────────────────────────────────────────

  /** One class's sessions (any viewer of the class), or every class the user teaches or attends. */
  async list(actor: AuthUser, classId?: string): Promise<LiveSessionsResponse> {
    const now = new Date();
    const groups: Array<{ where: Prisma.LiveSessionWhereInput; viewerRole: LiveViewerRole }> = [];
    if (classId) {
      const access = await this.classes.requireViewer(actor, classId);
      const viewerRole = this.roleFor(actor, access.viewerRole, access.klass.schoolId);
      if (!viewerRole) throw new NotFoundException('Class not found');
      groups.push({ where: { classId }, viewerRole });
    } else if (actor.status === 'ACTIVE') {
      groups.push(
        { where: { class: { teacher: { userId: actor.id } } }, viewerRole: 'host' },
        {
          where: {
            class: {
              archivedAt: null,
              enrollments: { some: { status: 'ACTIVE', student: { userId: actor.id } } },
            },
          },
          viewerRole: 'student',
        },
      );
    }

    const result: LiveSessionsResponse = {
      enabled: this.media.enabled,
      live: [],
      upcoming: [],
      past: [],
    };
    for (const { where, viewerRole } of groups) {
      const base = {
        ...where,
        school: { status: 'ACTIVE' },
      } satisfies Prisma.LiveSessionWhereInput;
      const [current, past] = await Promise.all([
        this.prisma.liveSession.findMany({
          where: {
            ...base,
            OR: [{ status: 'LIVE' }, { status: 'SCHEDULED', scheduledEndAt: { gte: now } }],
          },
          include: SESSION_INCLUDE,
          orderBy: [...ORDER_SOONEST],
        }),
        this.prisma.liveSession.findMany({
          where: {
            ...base,
            OR: [
              { status: { in: ['ENDED', 'CANCELLED'] } },
              { status: 'SCHEDULED', scheduledEndAt: { lt: now } },
            ],
          },
          include: SESSION_INCLUDE,
          orderBy: [...ORDER_LATEST],
          take: PAST_LIMIT,
        }),
      ]);
      const allowed = (row: SessionRow) => this.allowedIn(actor, viewerRole, row.schoolId);
      for (const row of current.filter(allowed)) {
        (row.status === 'LIVE' ? result.live : result.upcoming).push(
          toSummary(row, viewerRole, now),
        );
      }
      result.past.push(...past.filter(allowed).map((row) => toSummary(row, viewerRole, now)));
    }
    result.past = result.past
      .sort((a, b) => b.scheduledStartAt.localeCompare(a.scheduledStartAt))
      .slice(0, PAST_LIMIT);
    return result;
  }

  async detail(actor: AuthUser, sessionId: string): Promise<LiveSessionDetail> {
    const { row, viewerRole } = await this.view(actor, sessionId);
    return this.toDetail(row, viewerRole);
  }

  // ── Teacher: schedule, edit, cancel ──────────────────────────────────

  /** LIVE-01, INT-01: saved against the class, its school and its teacher. */
  async schedule(
    actor: AuthUser,
    classId: string,
    input: ScheduleLiveSessionRequest,
    context: RequestContext,
  ): Promise<LiveSessionDetail> {
    this.requireSetUp();
    const klass = await this.classes.requireTeacher(actor, classId, 'live.manage');
    const now = new Date();
    const start = new Date(input.scheduledStartAt);
    const refusal = scheduleRefusal(start, now);
    if (refusal) throw new BadRequestException(refusal);

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.liveSession.create({
        data: {
          schoolId: klass.schoolId,
          classId: klass.id,
          hostId: klass.teacherId,
          title: input.title,
          description: input.description || null,
          scheduledStartAt: start,
          scheduledEndAt: endOf(start, input.durationMinutes),
          roomName: roomNameFor(randomUUID()),
        },
      });
      await this.record(tx, actor, row, 'SCHEDULED', 'live.schedule', context, {
        after: snapshot(row),
      });
      return row;
    });
    this.publishScheduleChange(created, 'scheduled');
    return this.detail(actor, created.id);
  }

  /** Only before it starts (S13-D3). Moving it notifies the students again. */
  async update(
    actor: AuthUser,
    sessionId: string,
    input: UpdateLiveSessionRequest,
    context: RequestContext,
  ): Promise<LiveSessionDetail> {
    this.requireSetUp();
    const current = await this.hosted(actor, sessionId);
    if (current.status !== 'SCHEDULED') throw new ConflictException(LIVE_MESSAGES.notScheduled);

    const start = input.scheduledStartAt
      ? new Date(input.scheduledStartAt)
      : current.scheduledStartAt;
    const minutes =
      input.durationMinutes ??
      Math.round((current.scheduledEndAt.getTime() - current.scheduledStartAt.getTime()) / 60_000);
    const end = endOf(start, minutes);
    const moved =
      start.getTime() !== current.scheduledStartAt.getTime() ||
      end.getTime() !== current.scheduledEndAt.getTime();
    if (moved) {
      const refusal = scheduleRefusal(start, new Date());
      if (refusal) throw new BadRequestException(refusal);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.liveSession.updateMany({
        where: { id: current.id, status: 'SCHEDULED' },
        data: {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.description !== undefined && { description: input.description || null }),
          scheduledStartAt: start,
          scheduledEndAt: end,
        },
      });
      if (changed.count === 0) throw new ConflictException(LIVE_MESSAGES.notScheduled);
      const row = await tx.liveSession.findUniqueOrThrow({ where: { id: current.id } });
      await this.record(tx, actor, row, 'UPDATED', 'live.update', context, {
        before: snapshot(current),
        after: snapshot(row),
      });
      return row;
    });
    if (moved) this.publishScheduleChange(updated, 'moved');
    return this.detail(actor, updated.id);
  }

  async cancel(
    actor: AuthUser,
    sessionId: string,
    context: RequestContext,
  ): Promise<LiveSessionDetail> {
    const current = await this.hosted(actor, sessionId);
    if (current.status === 'CANCELLED') return this.detail(actor, current.id);
    if (current.status !== 'SCHEDULED') throw new ConflictException(LIVE_MESSAGES.notScheduled);
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.liveSession.updateMany({
        where: { id: current.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      if (changed.count === 0) throw new ConflictException(LIVE_MESSAGES.notScheduled);
      const row = await tx.liveSession.findUniqueOrThrow({ where: { id: current.id } });
      await this.record(tx, actor, row, 'CANCELLED', 'live.cancel', context, {
        before: { status: 'SCHEDULED' },
        after: { status: 'CANCELLED' },
      });
      return row;
    });
    this.publishScheduleChange(cancelled, 'cancelled');
    return this.detail(actor, cancelled.id);
  }

  // ── Teacher: start and end ───────────────────────────────────────────

  /** LIVE-02: opens the LiveKit room, then marks the session live (INT-05). */
  async start(
    actor: AuthUser,
    sessionId: string,
    context: RequestContext,
  ): Promise<LiveSessionDetail> {
    this.requireSetUp();
    const current = await this.hosted(actor, sessionId);
    const refusal = startRefusal(current, new Date());
    if (refusal) throw new ConflictException(refusal);
    if (current.status === 'LIVE') return this.detail(actor, current.id);
    const other = await this.prisma.liveSession.count({
      where: { classId: current.classId, status: 'LIVE', id: { not: current.id } },
    });
    if (other > 0) throw new ConflictException(LIVE_MESSAGES.anotherLive);

    await this.mediaCall(() => this.media.openRoom(current.roomName));
    try {
      await this.prisma.$transaction(async (tx) => {
        const changed = await tx.liveSession.updateMany({
          where: { id: current.id, status: 'SCHEDULED' },
          data: { status: 'LIVE', startedAt: new Date() },
        });
        if (changed.count === 0) throw new ConflictException(LIVE_MESSAGES.notScheduled);
        const row = await tx.liveSession.findUniqueOrThrow({ where: { id: current.id } });
        await this.record(tx, actor, row, 'STARTED', 'live.start', context, {
          before: { status: 'SCHEDULED' },
          after: { status: 'LIVE' },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(LIVE_MESSAGES.anotherLive);
      }
      throw error;
    }
    this.events.publish('LiveSessionStarted', {
      liveSessionId: current.id,
      classId: current.classId,
      schoolId: current.schoolId,
    });
    return this.detail(actor, current.id);
  }

  /** END-01, END-02: saves the end, then closes the room, which disconnects everyone. */
  async end(
    actor: AuthUser,
    sessionId: string,
    context: RequestContext,
  ): Promise<LiveSessionDetail> {
    const current = await this.hosted(actor, sessionId, { allowArchived: true });
    if (current.status === 'ENDED') return this.detail(actor, current.id);
    if (current.status !== 'LIVE') throw new ConflictException(LIVE_MESSAGES.notLive);
    const ended = await this.markEnded(current, 'HOST_ENDED', new Date(), {
      actor,
      context,
    });
    if (ended) {
      try {
        await this.media.closeRoom(current.roomName);
      } catch (error) {
        // The session is ended in Dhiyora; LiveKit also closes the empty room by itself.
        this.logger.error(`Could not close room ${current.roomName}: ${String(error)}`);
      }
    }
    return this.detail(actor, current.id);
  }

  /**
   * Marks a live session ended and closes open connections. Returns false if it was no longer
   * live. Also used when LiveKit reports the room closed (S13-5).
   */
  async markEnded(
    session: SessionRow | { id: string; schoolId: string; classId: string },
    reason: 'HOST_ENDED' | 'ROOM_EMPTY',
    at: Date,
    by: { actor: AuthUser; context: RequestContext } | { externalId: string },
  ): Promise<boolean> {
    const ended = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.liveSession.updateMany({
        where: { id: session.id, status: 'LIVE' },
        data: { status: 'ENDED', endedAt: at, endReason: reason },
      });
      if (changed.count === 0) return false;
      await closeOpenConnections(tx, session.id, at);
      await tx.liveSessionEvent.create({
        data: {
          schoolId: session.schoolId,
          liveSessionId: session.id,
          type: 'ENDED',
          actorId: 'actor' in by ? by.actor.id : null,
          externalId: 'externalId' in by ? by.externalId || null : null,
          data: { reason },
        },
      });
      if ('actor' in by) {
        await this.audit.record(
          {
            actorId: by.actor.id,
            schoolId: session.schoolId,
            action: 'live.end',
            entityType: 'LiveSession',
            entityId: session.id,
            before: { status: 'LIVE' },
            after: { status: 'ENDED' },
            context: by.context,
          },
          tx,
        );
      }
      return true;
    });
    if (ended) {
      this.events.publish('LiveSessionEnded', {
        liveSessionId: session.id,
        classId: session.classId,
        schoolId: session.schoolId,
        endReason: reason,
      });
    }
    return ended;
  }

  // ── Joining ──────────────────────────────────────────────────────────

  /**
   * LIVE-03, LIVE-04, INT-03, INT-04: the six checks (architecture rules), then a pass for this
   * room only: 1. signed in (session guard); 2. active account; 3. enrolled in the class, or its
   * teacher; 4. the session belongs to that class; 5. it is live; 6. the role allows joining,
   * and the teacher has not removed them from this session (Sprint 16).
   */
  async join(actor: AuthUser, sessionId: string): Promise<JoinLiveSessionResponse> {
    this.requireSetUp();
    const { row, viewerRole } = await this.view(actor, sessionId); // checks 2, 3 and 4
    if (viewerRole === 'administer') throw new NotFoundException(LIVE_MESSAGES.notFound); // 6
    if (row.status !== 'LIVE') throw new ConflictException(LIVE_MESSAGES.notLive); // 5
    if (viewerRole === 'student' && row.class.archivedAt) {
      throw new ConflictException(LIVE_MESSAGES.notLive);
    }
    const role = viewerRole === 'host' ? 'HOST' : 'STUDENT';
    // Sprint 16: a student removed by the teacher stays out (D3), and the pass carries only what
    // the teacher lets them use.
    let access: MediaAccess | undefined;
    if (role === 'STUDENT') {
      const saved = await this.prisma.liveSessionParticipant.findUnique({
        where: { liveSessionId_userId: { liveSessionId: row.id, userId: actor.id } },
      });
      if (saved?.blockedAt) throw new ForbiddenException(LIVE_MESSAGES.removed);
      if (saved) access = mediaAccessOf(saved);
    }
    const pass = await this.mediaCall(() =>
      this.media.issuePass({
        roomName: row.roomName,
        identity: actor.id,
        name: actor.name,
        role,
        access,
      }),
    );
    return {
      url: this.media.publicUrl,
      token: pass.token,
      expiresAt: pass.expiresAt.toISOString(),
      role,
      identity: actor.id,
    };
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  /**
   * The session and the reader's role, if they may see it; otherwise "not found". Also used by
   * the classroom chat (Sprint 15), so chat has exactly the same access as the session.
   */
  async view(actor: AuthUser, sessionId: string): Promise<Viewing> {
    const row = await this.prisma.liveSession.findUnique({
      where: { id: sessionId },
      include: SESSION_INCLUDE,
    });
    if (!row) throw new NotFoundException(LIVE_MESSAGES.notFound);
    const access = await this.classes.resolve(actor, row.classId);
    const viewerRole = access && this.roleFor(actor, access.viewerRole, row.schoolId);
    if (!viewerRole) throw new NotFoundException(LIVE_MESSAGES.notFound);
    return { row, viewerRole };
  }

  /** The session, if the actor is its class's teacher with `live.manage` (S13-D4). */
  private async hosted(
    actor: AuthUser,
    sessionId: string,
    options: { allowArchived?: boolean } = {},
  ): Promise<SessionRow> {
    const { row, viewerRole } = await this.view(actor, sessionId);
    if (viewerRole !== 'host') throw new NotFoundException(LIVE_MESSAGES.notFound);
    if (row.class.archivedAt && !options.allowArchived) {
      throw new ConflictException(LIVE_MESSAGES.archived);
    }
    return row;
  }

  private roleFor(
    actor: AuthUser,
    classRole: 'teach' | 'administer' | 'student',
    schoolId: string,
  ): LiveViewerRole | null {
    if (classRole === 'teach') return can(actor, 'live.manage', schoolId) ? 'host' : null;
    if (classRole === 'student') return can(actor, 'live.join', schoolId) ? 'student' : null;
    return 'administer';
  }

  private allowedIn(actor: AuthUser, viewerRole: LiveViewerRole, schoolId: string): boolean {
    if (viewerRole === 'host') return can(actor, 'live.manage', schoolId);
    if (viewerRole === 'student') {
      return can(actor, 'live.join', schoolId) && hasSchoolRole(actor, 'STUDENT', schoolId);
    }
    return can(actor, 'class.manage', schoolId); // school administrators (S13-D4)
  }

  private async toDetail(row: SessionRow, viewerRole: LiveViewerRole): Promise<LiveSessionDetail> {
    const now = new Date();
    let participants: LiveSessionDetail['participants'] = null;
    if (viewerRole !== 'student') {
      const rows = await this.prisma.liveSessionParticipant.findMany({
        where: { liveSessionId: row.id },
        include: { user: { select: { name: true } } },
      });
      participants = rows.map((p) => toParticipant(p, now)).sort(byRoleThenName);
    }
    return { ...toSummary(row, viewerRole, now), participants };
  }

  private requireSetUp(): void {
    if (!this.media.enabled) throw new ServiceUnavailableException(LIVE_MESSAGES.notSetUp);
  }

  /** A LiveKit call; if LiveKit cannot be reached, the reader is told to try again. */
  private async mediaCall<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logger.error(`LiveKit call failed: ${String(error)}`);
      throw new ServiceUnavailableException(
        'The live class service isn’t responding. Try again in a moment.',
      );
    }
  }

  private async record(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    row: { id: string; schoolId: string; classId: string },
    type: 'SCHEDULED' | 'UPDATED' | 'CANCELLED' | 'STARTED',
    action: string,
    context: RequestContext,
    change: { before?: Prisma.InputJsonValue; after?: Prisma.InputJsonValue },
  ): Promise<void> {
    await tx.liveSessionEvent.create({
      data: { schoolId: row.schoolId, liveSessionId: row.id, type, actorId: actor.id },
    });
    await this.audit.record(
      {
        actorId: actor.id,
        schoolId: row.schoolId,
        action,
        entityType: 'LiveSession',
        entityId: row.id,
        before: change.before,
        after: { classId: row.classId, ...(change.after as object) },
        context,
      },
      tx,
    );
  }

  private publishScheduleChange(
    row: { id: string; classId: string; schoolId: string; updatedAt: Date },
    change: 'scheduled' | 'moved' | 'cancelled',
  ): void {
    this.events.publish('LiveSessionScheduleChanged', {
      liveSessionId: row.id,
      classId: row.classId,
      schoolId: row.schoolId,
      change,
      changedAt: row.updatedAt.toISOString(),
    });
  }
}

function endOf(start: Date, minutes: number): Date {
  return new Date(start.getTime() + minutes * 60_000);
}

function snapshot(row: {
  title: string;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
}): Prisma.InputJsonValue {
  return {
    title: row.title,
    scheduledStartAt: row.scheduledStartAt.toISOString(),
    scheduledEndAt: row.scheduledEndAt.toISOString(),
  };
}
