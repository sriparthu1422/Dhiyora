import type {
  AuthUser,
  NotificationsResponse,
  NotificationView,
  ReadAllResponse,
} from '@dhiyora/types';
import { Injectable, NotFoundException } from '@nestjs/common';
import { can } from '../access/permissions.js';
import type { NotificationType, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QuizMarkingService } from '../quizzes/quiz-marking.service.js';
import {
  dedupeKeys,
  DUE_SOON_WINDOW_MS,
  type NotificationPayload,
  toNotificationView,
} from './notification-rules.js';

/** Students who receive class notifications: active enrollment, active account. */
const RECIPIENT_ENROLLMENTS = {
  status: 'ACTIVE',
  student: { user: { status: 'ACTIVE' } },
} satisfies Prisma.EnrollmentWhereInput;

/** Only classes that are in use: not archived, school active. */
const LIVE_CLASS = {
  archivedAt: null,
  school: { status: 'ACTIVE' },
} satisfies Prisma.ClassWhereInput;

/**
 * In-app notifications (Phase 1.11, S10-6). Sending runs in background jobs; reading is limited to
 * the user's own notifications (NOT-01, NOT-02).
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly marking: QuizMarkingService,
  ) {}

  // ── Reading (the user's own) ─────────────────────────────────────────

  async list(actor: AuthUser, before: string | undefined, limit: number) {
    if (!can(actor, 'notification.read')) {
      return {
        notifications: [],
        nextCursor: null,
        unreadCount: 0,
      } satisfies NotificationsResponse;
    }
    let cursor: { createdAt: Date; id: string } | null = null;
    if (before) {
      cursor = await this.prisma.notification.findFirst({
        where: { id: before, userId: actor.id },
        select: { createdAt: true, id: true },
      });
      if (!cursor) throw new NotFoundException('Notification not found');
    }
    const rows = await this.prisma.notification.findMany({
      where: {
        userId: actor.id,
        ...(cursor && {
          OR: [
            { createdAt: { lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    return {
      notifications: page.map(toNotificationView),
      nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
      unreadCount: await this.unreadCount(actor),
    } satisfies NotificationsResponse;
  }

  async unreadCount(actor: AuthUser): Promise<number> {
    if (!can(actor, 'notification.read')) return 0;
    return this.prisma.notification.count({ where: { userId: actor.id, readAt: null } });
  }

  /** NOT-02: marks one of your notifications as read (again is fine). */
  async markRead(actor: AuthUser, id: string): Promise<NotificationView> {
    const row = await this.prisma.notification.findFirst({ where: { id, userId: actor.id } });
    if (!row || !can(actor, 'notification.read')) {
      throw new NotFoundException('Notification not found');
    }
    if (row.readAt) return toNotificationView(row);
    return toNotificationView(
      await this.prisma.notification.update({
        where: { id: row.id },
        data: { readAt: new Date() },
      }),
    );
  }

  async markAllRead(actor: AuthUser): Promise<ReadAllResponse> {
    if (!can(actor, 'notification.read')) return { updated: 0 };
    const { count } = await this.prisma.notification.updateMany({
      where: { userId: actor.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }

  // ── Sending (background jobs) ────────────────────────────────────────

  /** NOT-01: every student of the class hears about a newly published assignment. */
  async assignmentPublished(assignmentId: string): Promise<number> {
    const a = await this.prisma.assignment.findFirst({
      where: { id: assignmentId, status: 'PUBLISHED', class: LIVE_CLASS },
      include: { class: { select: { id: true, name: true } } },
    });
    if (!a) return 0; // back to draft (or class archived) before the job ran
    return this.toClass(a.classId, a.schoolId, 'ASSIGNMENT_PUBLISHED', {
      key: dedupeKeys.assignmentPublished(a.id),
      payload: {
        classId: a.class.id,
        className: a.class.name,
        title: a.title,
        assignmentId: a.id,
        dueAt: a.dueAt?.toISOString() ?? null,
      },
    });
  }

  async quizPublished(quizId: string): Promise<number> {
    const q = await this.prisma.quiz.findFirst({
      where: { id: quizId, status: 'PUBLISHED', class: LIVE_CLASS },
      include: { class: { select: { id: true, name: true } } },
    });
    if (!q) return 0;
    return this.toClass(q.classId, q.schoolId, 'QUIZ_PUBLISHED', {
      key: dedupeKeys.quizPublished(q.id),
      payload: {
        classId: q.class.id,
        className: q.class.name,
        title: q.title,
        quizId: q.id,
        dueAt: q.closesAt?.toISOString() ?? null,
      },
    });
  }

  /**
   * Live classes (S13-D5): the class's students hear when one is scheduled, moved or cancelled.
   * Each change is its own notification; a change that was replaced by a later one is skipped.
   */
  async liveScheduleChanged(
    liveSessionId: string,
    change: 'scheduled' | 'moved' | 'cancelled',
    changedAt: string,
  ): Promise<number> {
    const s = await this.prisma.liveSession.findFirst({
      where: {
        id: liveSessionId,
        updatedAt: new Date(changedAt),
        class: LIVE_CLASS,
        status: change === 'cancelled' ? 'CANCELLED' : 'SCHEDULED',
      },
      include: { class: { select: { id: true, name: true } } },
    });
    if (!s) return 0; // changed again (or started) before the job ran
    return this.toClass(s.classId, s.schoolId, 'CLASS_SCHEDULE_CHANGED', {
      key: dedupeKeys.liveScheduleChanged(s.id, changedAt),
      payload: {
        classId: s.class.id,
        className: s.class.name,
        title: s.title,
        liveSessionId: s.id,
        change,
        dueAt: s.scheduledStartAt.toISOString(),
      },
    });
  }

  /** S13-D5: the class's students hear that the teacher has started the live class. */
  async liveStarting(liveSessionId: string): Promise<number> {
    const s = await this.prisma.liveSession.findFirst({
      where: { id: liveSessionId, status: 'LIVE', class: LIVE_CLASS },
      include: { class: { select: { id: true, name: true } } },
    });
    if (!s) return 0; // already ended
    return this.toClass(s.classId, s.schoolId, 'LIVE_CLASS_STARTING', {
      key: dedupeKeys.liveStarting(s.id),
      payload: {
        classId: s.class.id,
        className: s.class.name,
        title: s.title,
        liveSessionId: s.id,
        dueAt: s.scheduledStartAt.toISOString(),
      },
    });
  }

  /** The student whose work was returned with a grade (S8-1). */
  async assignmentReturned(submissionId: string, returnedAt: string): Promise<number> {
    const s = await this.prisma.submission.findFirst({
      where: {
        id: submissionId,
        status: 'RETURNED',
        returnedAt: new Date(returnedAt),
        assignment: { class: { school: { status: 'ACTIVE' } } },
        student: { user: { status: 'ACTIVE' } },
      },
      include: {
        student: { select: { userId: true } },
        assignment: { include: { class: { select: { id: true, name: true } } } },
      },
    });
    if (!s) return 0; // changed again before the job ran
    const { assignment } = s;
    return this.create([s.student.userId], s.schoolId, 'ASSIGNMENT_GRADED', {
      key: dedupeKeys.assignmentReturned(s.id, returnedAt),
      payload: {
        classId: assignment.class.id,
        className: assignment.class.name,
        title: assignment.title,
        assignmentId: assignment.id,
      },
    });
  }

  /**
   * S10-6: reminders for published work due within 24 hours, to students who have not handed it
   * in. S10-7: also submits quiz attempts whose time ran out (instead of waiting for a reader).
   */
  async sweep(now = new Date()): Promise<{ reminders: number }> {
    await this.marking.finishOverdue({});
    const due = await this.prisma.assignment.findMany({
      where: {
        status: 'PUBLISHED',
        dueAt: { gt: now, lte: new Date(now.getTime() + DUE_SOON_WINDOW_MS) },
        class: LIVE_CLASS,
      },
      include: { class: { select: { id: true, name: true } } },
    });
    let reminders = 0;
    for (const a of due) {
      const students = await this.prisma.enrollment.findMany({
        where: {
          classId: a.classId,
          ...RECIPIENT_ENROLLMENTS,
          student: {
            ...RECIPIENT_ENROLLMENTS.student,
            submissions: { none: { assignmentId: a.id } },
          },
        },
        select: { student: { select: { userId: true } } },
      });
      reminders += await this.create(
        students.map((e) => e.student.userId),
        a.schoolId,
        'ASSIGNMENT_DUE_SOON',
        {
          key: dedupeKeys.assignmentDueSoon(a.id, a.dueAt!),
          payload: {
            classId: a.class.id,
            className: a.class.name,
            title: a.title,
            assignmentId: a.id,
            dueAt: a.dueAt!.toISOString(),
          },
        },
      );
    }
    return { reminders };
  }

  private async toClass(
    classId: string,
    schoolId: string,
    type: NotificationType,
    content: { key: string; payload: NotificationPayload },
  ): Promise<number> {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { classId, ...RECIPIENT_ENROLLMENTS },
      select: { student: { select: { userId: true } } },
    });
    return this.create(
      enrollments.map((e) => e.student.userId),
      schoolId,
      type,
      content,
    );
  }

  /** Inserts one row per user; rows that already exist for the same subject are skipped. */
  private async create(
    userIds: string[],
    schoolId: string,
    type: NotificationType,
    content: { key: string; payload: NotificationPayload },
  ): Promise<number> {
    if (userIds.length === 0) return 0;
    const { count } = await this.prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        schoolId,
        type,
        payload: content.payload as unknown as Prisma.InputJsonValue,
        dedupeKey: content.key,
      })),
      skipDuplicates: true,
    });
    return count;
  }
}
