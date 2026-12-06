import type { AuthUser, ClassEnrollment, EnrollmentStatus, MyEnrollment } from '@dhiyora/types';
import { ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { hasSchoolRole } from '../access/permissions.js';
import { MembershipService } from '../access/membership.service.js';
import { AuditService } from '../audit/audit.service.js';
import { DomainEvents } from '../events/domain-events.js';
import type { RequestContext } from '../auth/auth.types.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ClassAccessService } from './class-access.service.js';

/** Unanswered join requests expire after 14 days (owner decision S6-4). */
export const JOIN_REQUEST_TTL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One message for every unusable code, so codes cannot be probed (CLS-04). */
export const INVALID_CODE_MESSAGE = 'This class code is not valid. Check it with your teacher.';

const MY_ENROLLMENT_INCLUDE = {
  class: {
    include: {
      school: { select: { id: true, name: true } },
      teacher: { select: { user: { select: { name: true } } } },
      subjects: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
    },
  },
} satisfies Prisma.EnrollmentInclude;

type EnrollmentWithClass = Prisma.EnrollmentGetPayload<{ include: typeof MY_ENROLLMENT_INCLUDE }>;

export type EnrollmentDecision = 'approve' | 'reject' | 'remove';

/** Joining classes, approving join requests and removing students (Phase 1.6). */
@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly membership: MembershipService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * CLS-03 / CLS-04: a signed-in user enters a class code.
   * - S6-2: someone not yet a student of the school only creates a request; the STUDENT role is
   *   granted when the teacher approves.
   * - S6-3: with approval turned off, students already in the school join at once.
   * - S6-5: a removed (or rejected) student may ask again, always with approval.
   */
  async join(user: AuthUser, code: string, context: RequestContext): Promise<MyEnrollment> {
    if (user.status !== 'ACTIVE') throw new NotFoundException(INVALID_CODE_MESSAGE);
    const klass = await this.prisma.class.findUnique({
      where: { classCode: code },
      include: { school: true, teacher: { select: { userId: true } } },
    });
    const usable =
      klass &&
      klass.archivedAt === null &&
      klass.school.status === 'ACTIVE' &&
      (klass.codeExpiresAt === null || klass.codeExpiresAt.getTime() > Date.now());
    if (!usable) throw new NotFoundException(INVALID_CODE_MESSAGE);
    if (klass.teacher.userId === user.id) {
      throw new ConflictException('You teach this class, so you cannot join it as a student');
    }

    const enrollmentId = await this.prisma
      .$transaction(async (tx) => {
        const student = await tx.studentProfile.upsert({
          where: { userId_schoolId: { userId: user.id, schoolId: klass.schoolId } },
          update: {},
          create: { userId: user.id, schoolId: klass.schoolId },
        });
        const existing = await tx.enrollment.findUnique({
          where: { classId_studentId: { classId: klass.id, studentId: student.id } },
        });
        const now = new Date();
        if (existing?.status === 'ACTIVE') {
          throw new ConflictException('You are already in this class');
        }
        if (existing?.status === 'PENDING' && existing.expiresAt && existing.expiresAt > now) {
          throw new ConflictException('You have already asked to join this class');
        }

        const wasTurnedAway = existing?.status === 'REMOVED' || existing?.status === 'REJECTED';
        const joinsAtOnce =
          !klass.joinRequiresApproval &&
          !wasTurnedAway &&
          hasSchoolRole(user, 'STUDENT', klass.schoolId);
        const data = joinsAtOnce
          ? {
              status: 'ACTIVE' as const,
              requestedAt: now,
              decidedAt: now,
              decidedById: null,
              expiresAt: null,
              removedAt: null,
            }
          : {
              status: 'PENDING' as const,
              requestedAt: now,
              decidedAt: null,
              decidedById: null,
              expiresAt: new Date(now.getTime() + JOIN_REQUEST_TTL_DAYS * DAY_MS),
              removedAt: null,
            };
        const enrollment = existing
          ? await tx.enrollment.update({ where: { id: existing.id }, data })
          : await tx.enrollment.create({
              data: { schoolId: klass.schoolId, classId: klass.id, studentId: student.id, ...data },
            });
        await this.audit.record(
          {
            actorId: user.id,
            schoolId: klass.schoolId,
            action: joinsAtOnce ? 'enrollment.join' : 'enrollment.request',
            entityType: 'Enrollment',
            entityId: enrollment.id,
            before: existing ? { status: existing.status } : undefined,
            after: { status: enrollment.status, via: 'class-code' },
            context,
          },
          tx,
        );
        return enrollment.id;
      })
      .catch((error: unknown) => {
        // Two requests at the same moment: the database keeps one enrollment per student per class.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException('You have already asked to join this class');
        }
        throw error;
      });
    return toMyEnrollment(
      await this.prisma.enrollment.findUniqueOrThrow({
        where: { id: enrollmentId },
        include: MY_ENROLLMENT_INCLUDE,
      }),
    );
  }

  /** The signed-in user's enrollments in every school (any status). */
  async listMine(user: AuthUser): Promise<MyEnrollment[]> {
    await this.expireStale({ student: { userId: user.id } });
    const enrollments = await this.prisma.enrollment.findMany({
      where: { student: { userId: user.id }, class: { school: { status: 'ACTIVE' } } },
      include: MY_ENROLLMENT_INCLUDE,
      orderBy: [{ requestedAt: 'desc' }],
      take: 500,
    });
    return enrollments.map(toMyEnrollment);
  }

  /** The class's students and requests, for its teacher or school administrators. */
  async listForClass(
    actor: AuthUser,
    classId: string,
    status?: EnrollmentStatus,
  ): Promise<ClassEnrollment[]> {
    const { klass } = await this.access.requireStaff(actor, classId);
    await this.expireStale({ classId: klass.id });
    const enrollments = await this.prisma.enrollment.findMany({
      where: { classId: klass.id, ...(status ? { status } : {}) },
      include: {
        student: { include: { user: { select: { id: true, name: true, email: true } } } },
      },
      orderBy: [{ status: 'asc' }, { requestedAt: 'asc' }],
      take: 1000,
    });
    return enrollments.map((e) => ({
      id: e.id,
      status: e.status,
      student: {
        userId: e.student.user.id,
        name: e.student.user.name,
        email: e.student.user.email,
      },
      requestedAt: e.requestedAt.toISOString(),
      decidedAt: e.decidedAt?.toISOString() ?? null,
      expiresAt: e.status === 'PENDING' ? (e.expiresAt?.toISOString() ?? null) : null,
    }));
  }

  /** The teacher approves or rejects a join request, or removes a student. */
  async decide(
    actor: AuthUser,
    classId: string,
    enrollmentId: string,
    decision: EnrollmentDecision,
    context: RequestContext,
  ): Promise<void> {
    const klass = await this.access.requireTeacher(actor, classId, 'enrollment.manage');
    let removedUserId = null as string | null;
    const expired = await this.prisma.$transaction(async (tx) => {
      // Scoped to the class in the URL: an enrollment of another class is "not found".
      const enrollment = await tx.enrollment.findFirst({
        where: { id: enrollmentId, classId: klass.id },
        include: { student: { select: { userId: true } } },
      });
      if (!enrollment) throw new NotFoundException('Enrollment not found');
      const now = new Date();

      if (decision === 'remove') {
        if (enrollment.status !== 'ACTIVE') {
          throw new ConflictException('Only students in the class can be removed');
        }
      } else {
        if (enrollment.status !== 'PENDING') {
          throw new ConflictException('This request has already been answered');
        }
        if (enrollment.expiresAt && enrollment.expiresAt <= now) {
          await tx.enrollment.update({ where: { id: enrollment.id }, data: { status: 'EXPIRED' } });
          return true;
        }
      }

      const status = { approve: 'ACTIVE', reject: 'REJECTED', remove: 'REMOVED' } as const;
      await tx.enrollment.update({
        where: { id: enrollment.id },
        data: {
          status: status[decision],
          decidedAt: now,
          decidedById: actor.id,
          expiresAt: null,
          ...(decision === 'remove' ? { removedAt: now } : {}),
        },
      });
      if (decision === 'remove') removedUserId = enrollment.student.userId;
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: `enrollment.${decision}`,
          entityType: 'Enrollment',
          entityId: enrollment.id,
          before: { status: enrollment.status },
          after: { status: status[decision], studentUserId: enrollment.student.userId },
          context,
        },
        tx,
      );
      if (decision === 'approve') {
        await this.ensureStudentRole(tx, {
          userId: enrollment.student.userId,
          schoolId: klass.schoolId,
          actorId: actor.id,
          via: `enrollment:${enrollment.id}`,
          context,
        });
      }
      return false;
    });
    if (removedUserId) {
      // INT-10: a student removed during a live class is disconnected from it.
      this.events.publish('AccessRevoked', {
        userId: removedUserId,
        schoolId: klass.schoolId,
        classId: klass.id,
        reason: 'enrollment-removed',
      });
    }
    if (expired) {
      throw new GoneException(
        'This request expired before it was answered. The student can ask again.',
      );
    }
  }

  /**
   * Adds a student to a class at once (used when a class invitation is accepted, which is the
   * teacher's approval). Grants the STUDENT role in the school if needed. Runs in the caller's
   * transaction.
   */
  async activate(
    tx: Prisma.TransactionClient,
    input: {
      userId: string;
      classId: string;
      schoolId: string;
      actorId: string;
      via: string;
      context?: RequestContext;
    },
  ): Promise<void> {
    const student = await tx.studentProfile.upsert({
      where: { userId_schoolId: { userId: input.userId, schoolId: input.schoolId } },
      update: {},
      create: { userId: input.userId, schoolId: input.schoolId },
    });
    const now = new Date();
    const data = {
      status: 'ACTIVE' as const,
      decidedAt: now,
      decidedById: input.actorId,
      expiresAt: null,
      removedAt: null,
    };
    const enrollment = await tx.enrollment.upsert({
      where: { classId_studentId: { classId: input.classId, studentId: student.id } },
      update: data,
      create: {
        schoolId: input.schoolId,
        classId: input.classId,
        studentId: student.id,
        requestedAt: now,
        ...data,
      },
    });
    await this.audit.record(
      {
        actorId: input.actorId,
        schoolId: input.schoolId,
        action: 'enrollment.join',
        entityType: 'Enrollment',
        entityId: enrollment.id,
        after: { status: 'ACTIVE', via: input.via },
        context: input.context,
      },
      tx,
    );
    await this.ensureStudentRole(tx, input);
  }

  private async ensureStudentRole(
    tx: Prisma.TransactionClient,
    input: {
      userId: string;
      schoolId: string;
      actorId: string;
      via: string;
      context?: RequestContext;
    },
  ): Promise<void> {
    const hasRole = await tx.userRole.count({
      where: { userId: input.userId, schoolId: input.schoolId, role: { name: 'STUDENT' } },
    });
    if (hasRole > 0) return;
    await this.membership.grantRole(tx, { ...input, role: 'STUDENT' });
  }

  /** Marks unanswered requests past their expiry as EXPIRED (S6-4). */
  private async expireStale(where: Prisma.EnrollmentWhereInput): Promise<void> {
    await this.prisma.enrollment.updateMany({
      where: { ...where, status: 'PENDING', expiresAt: { lte: new Date() } },
      data: { status: 'EXPIRED' },
    });
  }
}

function toMyEnrollment(e: EnrollmentWithClass): MyEnrollment {
  return {
    id: e.id,
    status: e.status,
    requestedAt: e.requestedAt.toISOString(),
    decidedAt: e.decidedAt?.toISOString() ?? null,
    expiresAt: e.status === 'PENDING' ? (e.expiresAt?.toISOString() ?? null) : null,
    class: {
      id: e.class.id,
      name: e.class.name,
      description: e.status === 'ACTIVE' ? e.class.description : null,
      school: e.class.school,
      teacher: { name: e.class.teacher.user.name },
      subjects: e.status === 'ACTIVE' ? e.class.subjects : [],
    },
  };
}
