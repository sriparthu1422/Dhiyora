import type {
  AuthUser,
  ClassDetail,
  ClassSummary,
  CreateClassRequest,
  SubjectSummary,
  UpdateClassRequest,
} from '@dhiyora/types';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { can } from '../access/permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CLASS_INCLUDE,
  ClassAccessService,
  type ClassWithRelations,
} from './class-access.service.js';
import { CLASS_CODE_ATTEMPTS, generateClassCode } from './class-code.js';

const isUniqueViolation = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Classes, class codes and subjects (Phase 1.6 — teacher side). */
@Injectable()
export class ClassesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly audit: AuditService,
  ) {}

  /** CLS-01: a teacher creates a class in a school where they teach (checked by the route guard). */
  async create(
    actor: AuthUser,
    schoolId: string,
    input: CreateClassRequest,
    context: RequestContext,
  ): Promise<ClassDetail> {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school || school.status !== 'ACTIVE') throw new NotFoundException('School not found');

    for (let attempt = 1; ; attempt += 1) {
      try {
        const id = await this.prisma.$transaction(async (tx) => {
          const teacher = await tx.teacherProfile.upsert({
            where: { userId_schoolId: { userId: actor.id, schoolId } },
            update: {},
            create: { userId: actor.id, schoolId },
          });
          const klass = await tx.class.create({
            data: {
              schoolId,
              teacherId: teacher.id,
              name: input.name,
              description: input.description ?? null,
              // S11-5: the school's default when the teacher does not choose.
              joinRequiresApproval:
                input.joinRequiresApproval ?? school.defaultJoinRequiresApproval,
              classCode: generateClassCode(),
            },
          });
          await this.audit.record(
            {
              actorId: actor.id,
              schoolId,
              action: 'class.create',
              entityType: 'Class',
              entityId: klass.id,
              after: { name: klass.name, joinRequiresApproval: klass.joinRequiresApproval },
              context,
            },
            tx,
          );
          return klass.id;
        });
        return this.detail(actor, id);
      } catch (error) {
        // A generated code clashed with an existing one: try again with a new code.
        if (isUniqueViolation(error) && attempt < CLASS_CODE_ATTEMPTS) continue;
        throw error;
      }
    }
  }

  /** The classes the user teaches, in schools where they still hold the teacher role. */
  async listTeaching(actor: AuthUser): Promise<ClassSummary[]> {
    const schoolIds = actor.roles
      .filter((r) => r.role === 'TEACHER' && r.schoolId && can(actor, 'class.view', r.schoolId))
      .map((r) => r.schoolId as string);
    if (schoolIds.length === 0) return [];
    const classes = await this.prisma.class.findMany({
      where: { schoolId: { in: schoolIds }, teacher: { userId: actor.id } },
      include: CLASS_INCLUDE,
      orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }],
      take: 500,
    });
    return this.summaries(classes);
  }

  /** Every class in a school, for its administrators (read-only in Sprint 6). */
  async listForSchool(schoolId: string): Promise<ClassSummary[]> {
    const classes = await this.prisma.class.findMany({
      where: { schoolId },
      include: CLASS_INCLUDE,
      orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }],
      take: 1000,
    });
    return this.summaries(classes);
  }

  /** A class as the viewer may see it (code and settings for staff only). */
  async detail(actor: AuthUser, classId: string): Promise<ClassDetail> {
    const { klass, viewerRole } = await this.access.requireViewer(actor, classId);
    const counts =
      viewerRole === 'student' ? null : (await this.enrollmentCounts([klass.id])).get(klass.id)!;
    return {
      id: klass.id,
      name: klass.name,
      description: klass.description,
      school: { id: klass.school.id, name: klass.school.name },
      teacher: { name: klass.teacher.user.name },
      archived: klass.archivedAt !== null,
      createdAt: klass.createdAt.toISOString(),
      subjects: klass.subjects,
      viewerRole,
      manage: counts
        ? {
            classCode: klass.classCode,
            codeExpiresAt: klass.codeExpiresAt?.toISOString() ?? null,
            joinRequiresApproval: klass.joinRequiresApproval,
            counts: { students: counts.students, pendingRequests: counts.pendingRequests },
          }
        : null,
    };
  }

  /** Edit name, description, the approval setting and the code's expiry. */
  async update(
    actor: AuthUser,
    classId: string,
    input: UpdateClassRequest,
    context: RequestContext,
  ): Promise<ClassDetail> {
    const klass = await this.access.requireTeacher(actor, classId);
    let codeExpiresAt: Date | null | undefined;
    if (input.codeExpiresAt !== undefined) {
      codeExpiresAt = input.codeExpiresAt === null ? null : new Date(input.codeExpiresAt);
      if (codeExpiresAt && codeExpiresAt.getTime() <= Date.now()) {
        throw new BadRequestException('The code’s expiry must be in the future');
      }
    }
    const data: Prisma.ClassUpdateInput = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.joinRequiresApproval !== undefined
        ? { joinRequiresApproval: input.joinRequiresApproval }
        : {}),
      ...(codeExpiresAt !== undefined ? { codeExpiresAt } : {}),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.class.update({ where: { id: klass.id }, data });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'class.update',
          entityType: 'Class',
          entityId: klass.id,
          before: {
            name: klass.name,
            joinRequiresApproval: klass.joinRequiresApproval,
            codeExpiresAt: klass.codeExpiresAt?.toISOString() ?? null,
          },
          after: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.joinRequiresApproval !== undefined
              ? { joinRequiresApproval: input.joinRequiresApproval }
              : {}),
            ...(codeExpiresAt !== undefined
              ? { codeExpiresAt: codeExpiresAt?.toISOString() ?? null }
              : {}),
          },
          context,
        },
        tx,
      );
    });
    return this.detail(actor, klass.id);
  }

  /** Archive (no joining, no changes) or restore a class. */
  async setArchived(
    actor: AuthUser,
    classId: string,
    archived: boolean,
    context: RequestContext,
  ): Promise<ClassDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'class.update', {
      allowArchived: true,
    });
    if ((klass.archivedAt !== null) === archived) return this.detail(actor, klass.id);
    await this.prisma.$transaction(async (tx) => {
      await tx.class.update({
        where: { id: klass.id },
        data: { archivedAt: archived ? new Date() : null },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: archived ? 'class.archive' : 'class.restore',
          entityType: 'Class',
          entityId: klass.id,
          context,
        },
        tx,
      );
    });
    return this.detail(actor, klass.id);
  }

  /** CLS-02 / code rotation: a new code replaces the old one, which stops working at once. */
  async rotateCode(
    actor: AuthUser,
    classId: string,
    context: RequestContext,
  ): Promise<ClassDetail> {
    const klass = await this.access.requireTeacher(actor, classId);
    for (let attempt = 1; ; attempt += 1) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.class.update({
            where: { id: klass.id },
            data: { classCode: generateClassCode() },
          });
          // The codes themselves are not written to the audit log.
          await this.audit.record(
            {
              actorId: actor.id,
              schoolId: klass.schoolId,
              action: 'class.code.rotate',
              entityType: 'Class',
              entityId: klass.id,
              context,
            },
            tx,
          );
        });
        return this.detail(actor, klass.id);
      } catch (error) {
        if (isUniqueViolation(error) && attempt < CLASS_CODE_ATTEMPTS) continue;
        throw error;
      }
    }
  }

  // ── Subjects ───────────────────────────────────────────────────────

  async addSubject(
    actor: AuthUser,
    classId: string,
    name: string,
    context: RequestContext,
  ): Promise<SubjectSummary> {
    const klass = await this.access.requireTeacher(actor, classId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const subject = await tx.subject.create({
          data: { schoolId: klass.schoolId, classId: klass.id, name },
          select: { id: true, name: true },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: 'subject.create',
            entityType: 'Subject',
            entityId: subject.id,
            after: { classId: klass.id, name },
            context,
          },
          tx,
        );
        return subject;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This class already has a subject with that name');
      }
      throw error;
    }
  }

  async renameSubject(
    actor: AuthUser,
    classId: string,
    subjectId: string,
    name: string,
    context: RequestContext,
  ): Promise<SubjectSummary> {
    const klass = await this.access.requireTeacher(actor, classId);
    const subject = this.ownSubject(klass, subjectId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.subject.update({
          where: { id: subject.id },
          data: { name },
          select: { id: true, name: true },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: 'subject.rename',
            entityType: 'Subject',
            entityId: subject.id,
            before: { name: subject.name },
            after: { name },
            context,
          },
          tx,
        );
        return updated;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This class already has a subject with that name');
      }
      throw error;
    }
  }

  async removeSubject(
    actor: AuthUser,
    classId: string,
    subjectId: string,
    context: RequestContext,
  ): Promise<void> {
    const klass = await this.access.requireTeacher(actor, classId);
    const subject = this.ownSubject(klass, subjectId);
    await this.prisma.$transaction(async (tx) => {
      await tx.subject.delete({ where: { id: subject.id } });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'subject.delete',
          entityType: 'Subject',
          entityId: subject.id,
          before: { classId: klass.id, name: subject.name },
          context,
        },
        tx,
      );
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────

  private ownSubject(klass: ClassWithRelations, subjectId: string): SubjectSummary {
    const subject = klass.subjects.find((s) => s.id === subjectId);
    if (!subject) throw new NotFoundException('Subject not found');
    return subject;
  }

  /** Active students and unanswered (unexpired) join requests per class. */
  async enrollmentCounts(
    classIds: string[],
  ): Promise<Map<string, { students: number; pendingRequests: number }>> {
    const result = new Map(classIds.map((id) => [id, { students: 0, pendingRequests: 0 }]));
    if (classIds.length === 0) return result;
    const now = new Date();
    const [active, pending] = await Promise.all([
      this.prisma.enrollment.groupBy({
        by: ['classId'],
        where: { classId: { in: classIds }, status: 'ACTIVE' },
        _count: { _all: true },
      }),
      this.prisma.enrollment.groupBy({
        by: ['classId'],
        where: { classId: { in: classIds }, status: 'PENDING', expiresAt: { gt: now } },
        _count: { _all: true },
      }),
    ]);
    for (const row of active) result.get(row.classId)!.students = row._count._all;
    for (const row of pending) result.get(row.classId)!.pendingRequests = row._count._all;
    return result;
  }

  private async summaries(classes: ClassWithRelations[]): Promise<ClassSummary[]> {
    const counts = await this.enrollmentCounts(classes.map((c) => c.id));
    return classes.map((c) => {
      const n = counts.get(c.id)!;
      return {
        id: c.id,
        name: c.name,
        description: c.description,
        school: { id: c.school.id, name: c.school.name },
        teacher: { name: c.teacher.user.name },
        archived: c.archivedAt !== null,
        createdAt: c.createdAt.toISOString(),
        counts: {
          students: n.students,
          pendingRequests: n.pendingRequests,
          subjects: c.subjects.length,
        },
      };
    });
  }
}
