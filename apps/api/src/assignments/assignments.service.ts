import { randomUUID } from 'node:crypto';
import type {
  AssignmentCounts,
  AssignmentDetail,
  AssignmentFile,
  AuthUser,
  ClassAssignmentsResponse,
  CreateAssignmentRequest,
  StudentAssignment,
  TeacherAssignment,
  UpdateAssignmentRequest,
} from '@dhiyora/types';
import {
  ASSIGNMENT_FILE_TYPES_TEXT,
  ASSIGNMENT_MAX_FILES,
  assignmentTypeForName,
  formatFileSize,
  materialTypeForMime,
} from '@dhiyora/validation';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { can, hasSchoolRole } from '../access/permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { DomainEvents } from '../events/domain-events.js';
import { ClassAccessService, type ClassWithRelations } from '../classes/class-access.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  type FileDisposition,
  FILE_LINK_TTL_SECONDS,
  FileStorage,
  safeFileName,
} from '../storage/file-storage.js';
import { checkUploadedFile, type FileRules, type UploadedFileInfo } from '../storage/uploads.js';
import { handInTiming } from './assignment-rules.js';
import {
  ASSIGNMENT_INCLUDE,
  ASSIGNMENT_ORDER,
  type AssignmentRow,
  emptyCounts,
  toAssignmentFile,
  toAssignmentSummary,
  toMySubmission,
  toMySubmissionSummary,
  toNumber,
} from './assignment-views.js';

/** S8-4: documents and images up to 25 MB on assignments and submissions. */
export const ASSIGNMENT_FILE_RULES: FileRules = {
  typeForName: assignmentTypeForName,
  notAllowed: `This type of file cannot be uploaded. Use ${ASSIGNMENT_FILE_TYPES_TEXT}.`,
  tooLarge: (type) => `This file is too large. The limit is ${formatFileSize(type.maxBytes)}.`,
};

export const ASSIGNMENT_NOT_FOUND = 'Assignment not found';
const FILE_NOT_FOUND = 'File not found';
const PAST_DUE_DATE = 'Choose a due date in the future.';

/** Storage folder of an assignment's files (teacher attachments and student hand-ins). */
export function assignmentStoragePrefix(row: { schoolId: string; classId: string; id: string }) {
  return `schools/${row.schoolId}/classes/${row.classId}/assignments/${row.id}`;
}

/**
 * Assignments (Phase 1.8, teacher side, and the lists for every viewer). Hand-ins and grading are
 * in SubmissionsService. Access is decided per class by ClassAccessService: the class's teacher
 * manages; school administrators view; enrolled students see published assignments only.
 */
@Injectable()
export class AssignmentsService {
  private readonly logger = new Logger(AssignmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  // ── Viewing ──────────────────────────────────────────────────────────

  /**
   * The assignment for any viewer of the class. Students need `assignment.submit` and see only
   * published assignments; anything else is "not found".
   */
  async viewable(actor: AuthUser, classId: string, assignmentId: string) {
    const { klass, viewerRole } = await this.access.requireViewer(actor, classId);
    const assignment = await this.find(klass.id, assignmentId);
    if (
      viewerRole === 'student' &&
      (assignment.status !== 'PUBLISHED' || !can(actor, 'assignment.submit', klass.schoolId))
    ) {
      throw new NotFoundException(ASSIGNMENT_NOT_FOUND);
    }
    return { klass, viewerRole, assignment };
  }

  async detail(actor: AuthUser, classId: string, assignmentId: string): Promise<AssignmentDetail> {
    const { viewerRole, assignment } = await this.viewable(actor, classId, assignmentId);
    const base = {
      ...toAssignmentSummary(assignment),
      class: {
        id: assignment.class.id,
        name: assignment.class.name,
        archived: assignment.class.archivedAt !== null,
      },
      attachments: assignment.attachments.map(toAssignmentFile),
      viewerRole,
    };
    if (viewerRole !== 'student') {
      const counts = await this.counts([assignment]);
      return { ...base, counts: counts.get(assignment.id)!, mySubmission: null, closed: false };
    }
    const submission = await this.prisma.submission.findFirst({
      where: { assignmentId: assignment.id, student: { userId: actor.id } },
      include: { attachments: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } } },
    });
    return {
      ...base,
      counts: null,
      mySubmission: submission ? toMySubmission(submission) : null,
      closed: isClosed(assignment),
    };
  }

  async listForClass(actor: AuthUser, classId: string): Promise<ClassAssignmentsResponse> {
    const { klass, viewerRole } = await this.access.requireViewer(actor, classId);
    if (viewerRole === 'student') {
      if (!can(actor, 'assignment.submit', klass.schoolId)) {
        throw new NotFoundException('Class not found');
      }
      const rows = await this.prisma.assignment.findMany({
        where: { classId: klass.id, status: 'PUBLISHED' },
        include: ASSIGNMENT_INCLUDE,
        orderBy: ASSIGNMENT_ORDER,
      });
      return { viewerRole, assignments: await this.forStudent(actor, rows) };
    }
    const rows = await this.prisma.assignment.findMany({
      where: { classId: klass.id },
      include: ASSIGNMENT_INCLUDE,
      orderBy: ASSIGNMENT_ORDER,
    });
    return { viewerRole, assignments: await this.forStaff(rows) };
  }

  /** Assignments in every class the user teaches (the teacher's Assignments page). */
  async listTeaching(actor: AuthUser): Promise<TeacherAssignment[]> {
    if (actor.status !== 'ACTIVE') return [];
    const rows = await this.prisma.assignment.findMany({
      where: { school: { status: 'ACTIVE' }, class: { teacher: { userId: actor.id } } },
      include: ASSIGNMENT_INCLUDE,
      orderBy: ASSIGNMENT_ORDER,
    });
    return this.forStaff(rows.filter((row) => can(actor, 'assignment.manage', row.schoolId)));
  }

  /** Published assignments in every class the student is actively enrolled in. */
  async listEnrolled(actor: AuthUser): Promise<StudentAssignment[]> {
    if (actor.status !== 'ACTIVE') return [];
    const rows = await this.prisma.assignment.findMany({
      where: {
        status: 'PUBLISHED',
        school: { status: 'ACTIVE' },
        class: { enrollments: { some: { status: 'ACTIVE', student: { userId: actor.id } } } },
      },
      include: ASSIGNMENT_INCLUDE,
      orderBy: ASSIGNMENT_ORDER,
    });
    return this.forStudent(
      actor,
      rows.filter(
        (row) =>
          can(actor, 'assignment.submit', row.schoolId) &&
          hasSchoolRole(actor, 'STUDENT', row.schoolId),
      ),
    );
  }

  // ── Teacher: create, edit, publish, delete ───────────────────────────

  /** ASM-01: always saved as a draft; the teacher adds files and publishes when ready. */
  async create(
    actor: AuthUser,
    classId: string,
    input: CreateAssignmentRequest,
    context: RequestContext,
  ): Promise<AssignmentDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'assignment.manage');
    const subjectId = checkSubject(klass, input.subjectId);
    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    if (dueAt && dueAt.getTime() <= Date.now()) throw new BadRequestException(PAST_DUE_DATE);

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.assignment.create({
        data: {
          schoolId: klass.schoolId,
          classId: klass.id,
          createdById: klass.teacherId,
          subjectId,
          title: input.title,
          instructions: input.instructions ?? '',
          dueAt,
          maxMarks: input.maxMarks,
          acceptLateSubmissions: input.acceptLateSubmissions ?? true,
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'assignment.create',
          entityType: 'Assignment',
          entityId: row.id,
          after: { classId: klass.id, ...snapshot(row) },
          context,
        },
        tx,
      );
      return row;
    });
    return this.detail(actor, klass.id, created.id);
  }

  async update(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    input: UpdateAssignmentRequest,
    context: RequestContext,
  ): Promise<AssignmentDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'assignment.manage');
    const current = await this.find(klass.id, assignmentId);
    const subjectId =
      input.subjectId === undefined ? undefined : checkSubject(klass, input.subjectId);

    let dueAt: Date | null | undefined;
    if (input.dueAt !== undefined) {
      dueAt = input.dueAt ? new Date(input.dueAt) : null;
      const changed = (dueAt?.getTime() ?? null) !== (current.dueAt?.getTime() ?? null);
      if (changed && dueAt && dueAt.getTime() <= Date.now()) {
        throw new BadRequestException(PAST_DUE_DATE);
      }
    }
    if (input.maxMarks !== undefined && input.maxMarks !== toNumber(current.maxMarks)) {
      const marked = await this.prisma.submission.count({
        where: { assignmentId: current.id, marks: { not: null } },
      });
      if (marked > 0) {
        throw new ConflictException(
          'Some work already has marks, so the maximum marks can no longer be changed.',
        );
      }
    }

    const before = snapshot(current);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.assignment.update({
        where: { id: current.id },
        data: {
          title: input.title,
          instructions: input.instructions,
          subjectId,
          dueAt,
          maxMarks: input.maxMarks,
          acceptLateSubmissions: input.acceptLateSubmissions,
        },
      });
      const after = snapshot(updated);
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
        (key) => after[key] !== before[key],
      );
      if (changed.length > 0) {
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: 'assignment.update',
            entityType: 'Assignment',
            entityId: current.id,
            before: pick(before, changed),
            after: pick(after, changed),
            context,
          },
          tx,
        );
      }
    });
    return this.detail(actor, klass.id, current.id);
  }

  /** ASM-01: students in the class see it from now on. */
  async publish(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    context: RequestContext,
  ): Promise<AssignmentDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'assignment.manage');
    const current = await this.find(klass.id, assignmentId);
    if (current.status === 'PUBLISHED') return this.detail(actor, klass.id, current.id);
    if (current.dueAt && current.dueAt.getTime() <= Date.now()) {
      throw new ConflictException('The due date has passed. Change it before publishing.');
    }
    await this.setStatus(actor, klass, current.id, 'PUBLISHED', context);
    return this.detail(actor, klass.id, current.id);
  }

  /** S8-5: back to draft only while nobody has handed in. */
  async unpublish(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    context: RequestContext,
  ): Promise<AssignmentDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'assignment.manage');
    const current = await this.find(klass.id, assignmentId);
    if (current.status === 'DRAFT') return this.detail(actor, klass.id, current.id);
    const handedIn = await this.prisma.submission.count({ where: { assignmentId: current.id } });
    if (handedIn > 0) {
      throw new ConflictException(
        'Students have already handed in work, so this assignment stays published.',
      );
    }
    await this.setStatus(actor, klass, current.id, 'DRAFT', context);
    return this.detail(actor, klass.id, current.id);
  }

  /** S8-5: only drafts are deleted (students never saw them); their files are removed too. */
  async remove(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    context: RequestContext,
  ): Promise<void> {
    const klass = await this.access.requireTeacher(actor, classId, 'assignment.manage');
    const current = await this.find(klass.id, assignmentId);
    if (current.status !== 'DRAFT') {
      throw new ConflictException(
        'Only drafts can be deleted. Move the assignment back to draft first.',
      );
    }
    const files = await this.prisma.file.findMany({ where: { assignmentId: current.id } });
    await this.prisma.$transaction(async (tx) => {
      // A draft cannot have submissions (it is never shown to students).
      await tx.file.deleteMany({ where: { assignmentId: current.id } });
      await tx.assignment.delete({ where: { id: current.id } });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'assignment.delete',
          entityType: 'Assignment',
          entityId: current.id,
          before: {
            classId: klass.id,
            ...snapshot(current),
            files: files.filter((f) => !f.deletedAt).map((f) => f.originalName),
          },
          context,
        },
        tx,
      );
    });
    await this.removeStored(files.filter((f) => !f.deletedAt).map((f) => f.storageKey));
  }

  // ── Teacher: attachments ─────────────────────────────────────────────

  async addAttachment(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    file: UploadedFileInfo | undefined,
    context: RequestContext,
  ): Promise<AssignmentFile> {
    if (!file) throw new BadRequestException('Choose a file to upload');
    const klass = await this.access.requireTeacher(actor, classId, 'assignment.manage');
    const assignment = await this.find(klass.id, assignmentId);
    if (assignment.attachments.length >= ASSIGNMENT_MAX_FILES) {
      throw new ConflictException(`An assignment can have at most ${ASSIGNMENT_MAX_FILES} files.`);
    }
    const fileName = safeFileName(file.originalname);
    const type = await checkUploadedFile(file, fileName, ASSIGNMENT_FILE_RULES);
    const storageKey = `${assignmentStoragePrefix(assignment)}/${randomUUID()}`;
    await this.storage.save(storageKey, file.path, type.mimeType);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.file.create({
          data: {
            schoolId: klass.schoolId,
            ownerId: actor.id,
            classId: klass.id,
            assignmentId: assignment.id,
            purpose: 'ASSIGNMENT_ATTACHMENT',
            visibility: 'CLASS',
            storageKey,
            originalName: fileName,
            mimeType: type.mimeType,
            sizeBytes: file.size,
          },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: 'assignment.attachment.add',
            entityType: 'File',
            entityId: created.id,
            after: { assignmentId: assignment.id, fileName, mimeType: type.mimeType },
            context,
          },
          tx,
        );
        return created;
      });
      return toAssignmentFile(row);
    } catch (error) {
      await this.storage.delete(storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeAttachment(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    fileId: string,
    context: RequestContext,
  ): Promise<void> {
    const klass = await this.access.requireTeacher(actor, classId, 'assignment.manage');
    const assignment = await this.find(klass.id, assignmentId);
    const file = assignment.attachments.find((f) => f.id === fileId);
    if (!file) throw new NotFoundException(FILE_NOT_FOUND);
    await this.prisma.$transaction(async (tx) => {
      await tx.file.update({ where: { id: file.id }, data: { deletedAt: new Date() } });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'assignment.attachment.remove',
          entityType: 'File',
          entityId: file.id,
          before: { assignmentId: assignment.id, fileName: file.originalName },
          context,
        },
        tx,
      );
    });
    await this.removeStored([file.storageKey]);
  }

  // ── Files: short-lived links ─────────────────────────────────────────

  /**
   * A 5-minute link to an assignment file or a submission file, after the access check:
   * - the teacher's attachments: anyone who may see the assignment;
   * - a student's hand-in files: the class's teacher, school administrators and that student.
   */
  async fileLink(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    fileId: string,
    mode: 'view' | 'download',
  ): Promise<string> {
    const { viewerRole, assignment } = await this.viewable(actor, classId, assignmentId);
    let file = assignment.attachments.find((f) => f.id === fileId);
    if (!file) {
      const submissionFile = await this.prisma.file.findFirst({
        where: {
          id: fileId,
          purpose: 'SUBMISSION_ATTACHMENT',
          deletedAt: null,
          submission: {
            assignmentId: assignment.id,
            ...(viewerRole === 'student' ? { student: { userId: actor.id } } : {}),
          },
        },
      });
      if (!submissionFile) throw new NotFoundException(FILE_NOT_FOUND);
      file = submissionFile;
    }
    const viewable = materialTypeForMime(file.mimeType)?.viewable ?? false;
    const disposition: FileDisposition = mode === 'view' && viewable ? 'inline' : 'attachment';
    return this.storage.signedUrl(file.storageKey, {
      disposition,
      fileName: file.originalName,
      contentType: file.mimeType,
      expiresInSeconds: FILE_LINK_TTL_SECONDS,
    });
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  async find(classId: string, assignmentId: string): Promise<AssignmentRow> {
    const row = await this.prisma.assignment.findFirst({
      where: { id: assignmentId, classId },
      include: ASSIGNMENT_INCLUDE,
    });
    if (!row) throw new NotFoundException(ASSIGNMENT_NOT_FOUND);
    return row;
  }

  /** Removes stored objects after their records were changed; failures are logged only. */
  async removeStored(keys: string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.storage.delete(key);
      } catch (error) {
        // The records already say removed, and no link is issued for them any more.
        this.logger.error(
          `Could not remove stored object ${key}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  private async setStatus(
    actor: AuthUser,
    klass: ClassWithRelations,
    assignmentId: string,
    status: 'DRAFT' | 'PUBLISHED',
    context: RequestContext,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.assignment.update({
        where: { id: assignmentId },
        data: { status, publishedAt: status === 'PUBLISHED' ? new Date() : null },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: status === 'PUBLISHED' ? 'assignment.publish' : 'assignment.unpublish',
          entityType: 'Assignment',
          entityId: assignmentId,
          context,
        },
        tx,
      );
    });
    // After the commit: students are notified in a background job (S10-6, S10-7).
    if (status === 'PUBLISHED') {
      this.events.publish('AssignmentPublished', {
        assignmentId,
        classId: klass.id,
        schoolId: klass.schoolId,
      });
    }
  }

  /** Submission counts per assignment, and active students per class. */
  private async counts(rows: AssignmentRow[]): Promise<Map<string, AssignmentCounts>> {
    const result = new Map<string, AssignmentCounts>();
    if (rows.length === 0) return result;
    const classIds = [...new Set(rows.map((r) => r.classId))];
    const [students, submissions] = await Promise.all([
      this.prisma.enrollment.groupBy({
        by: ['classId'],
        where: { classId: { in: classIds }, status: 'ACTIVE' },
        _count: { _all: true },
      }),
      this.prisma.submission.groupBy({
        by: ['assignmentId', 'status'],
        where: { assignmentId: { in: rows.map((r) => r.id) } },
        _count: { _all: true },
      }),
    ]);
    const studentsByClass = new Map(students.map((s) => [s.classId, s._count._all]));
    for (const row of rows) result.set(row.id, emptyCounts(studentsByClass.get(row.classId) ?? 0));
    for (const group of submissions) {
      const counts = result.get(group.assignmentId)!;
      counts.submitted += group._count._all;
      if (group.status === 'RETURNED') counts.returned += group._count._all;
      else counts.toReturn += group._count._all;
    }
    return result;
  }

  private async forStaff(rows: AssignmentRow[]): Promise<TeacherAssignment[]> {
    const counts = await this.counts(rows);
    return rows.map((row) => ({
      ...toAssignmentSummary(row),
      class: { id: row.class.id, name: row.class.name },
      attachmentCount: row.attachments.length,
      counts: counts.get(row.id)!,
    }));
  }

  private async forStudent(actor: AuthUser, rows: AssignmentRow[]): Promise<StudentAssignment[]> {
    const submissions = rows.length
      ? await this.prisma.submission.findMany({
          where: { assignmentId: { in: rows.map((r) => r.id) }, student: { userId: actor.id } },
        })
      : [];
    const byAssignment = new Map(submissions.map((s) => [s.assignmentId, s]));
    return rows.map((row) => {
      const submission = byAssignment.get(row.id);
      return {
        ...toAssignmentSummary(row),
        class: { id: row.class.id, name: row.class.name },
        attachmentCount: row.attachments.length,
        submission: submission ? toMySubmissionSummary(submission) : null,
        closed: isClosed(row),
      };
    });
  }
}

/** The due date has passed and late work is not accepted (S8-2). */
export function isClosed(row: { dueAt: Date | null; acceptLateSubmissions: boolean }): boolean {
  return handInTiming(new Date(), row.dueAt, row.acceptLateSubmissions).closed;
}

/** A subject must belong to the same class. */
function checkSubject(
  klass: ClassWithRelations,
  subjectId: string | null | undefined,
): string | null {
  if (!subjectId) return null;
  if (!klass.subjects.some((s) => s.id === subjectId)) {
    throw new BadRequestException('Choose one of this class’s subjects');
  }
  return subjectId;
}

function snapshot(row: Prisma.AssignmentGetPayload<object>) {
  return {
    title: row.title,
    instructions: row.instructions,
    subjectId: row.subjectId,
    dueAt: row.dueAt?.toISOString() ?? null,
    maxMarks: toNumber(row.maxMarks),
    acceptLateSubmissions: row.acceptLateSubmissions,
    status: row.status,
  };
}

function pick<T extends object>(value: T, keys: (keyof T)[]): Prisma.InputJsonValue {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Prisma.InputJsonValue;
}
