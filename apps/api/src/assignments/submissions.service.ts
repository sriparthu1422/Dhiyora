import { randomUUID } from 'node:crypto';
import type {
  AuthUser,
  GradeSubmissionRequest,
  MySubmission,
  SubmissionDetail,
  SubmissionRow,
  SubmissionsResponse,
  SubmitAssignmentFields,
} from '@dhiyora/types';
import { ASSIGNMENT_MAX_FILES } from '@dhiyora/validation';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { DomainEvents } from '../events/domain-events.js';
import { ClassAccessService } from '../classes/class-access.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FileStorage, safeFileName } from '../storage/file-storage.js';
import { checkUploadedFile, type UploadedFileInfo } from '../storage/uploads.js';
import {
  canHandInAgain,
  gradeOutcome,
  handInStatus,
  handInTiming,
  marksWithinMaximum,
} from './assignment-rules.js';
import {
  LIVE_FILES,
  SUBMISSION_INCLUDE,
  type SubmissionRowWithFiles,
  toAssignmentFile,
  toMySubmission,
  toNumber,
  toStaffSubmission,
} from './assignment-views.js';
import {
  ASSIGNMENT_FILE_RULES,
  ASSIGNMENT_NOT_FOUND,
  assignmentStoragePrefix,
  AssignmentsService,
} from './assignments.service.js';

const SUBMISSION_NOT_FOUND = 'Submission not found';
const REVIEW_STARTED =
  'Your teacher has started reviewing this work, so it can no longer be changed.';
const CHANGED_MEANWHILE = 'This work was changed in the meantime. Reload and try again.';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Hand-ins (ASM-02, ASM-03) and grading (ASM-04). All times, statuses and limits are decided here
 * on the server; the browser only sends the answer, the files and the teacher's marks.
 */
@Injectable()
export class SubmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly assignments: AssignmentsService,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  // ── Student: hand in ─────────────────────────────────────────────────

  /**
   * ASM-02 / ASM-03: an enrolled student hands in (or hands in again, S8-3) a written answer
   * and/or up to 5 files. `keepFileIds` keeps files of the earlier hand-in; the others are removed.
   */
  async handIn(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    fields: Required<SubmitAssignmentFields>,
    files: UploadedFileInfo[],
    context: RequestContext,
  ): Promise<MySubmission> {
    const { klass, viewerRole, assignment } = await this.assignments.viewable(
      actor,
      classId,
      assignmentId,
    );
    if (viewerRole !== 'student') {
      throw new ForbiddenException('Only students in the class can hand in work.');
    }
    if (klass.archivedAt) {
      throw new ConflictException('This class is archived, so work can no longer be handed in.');
    }
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId_schoolId: { userId: actor.id, schoolId: klass.schoolId } },
    });
    if (!profile) throw new NotFoundException(ASSIGNMENT_NOT_FOUND);

    const now = new Date();
    const timing = handInTiming(now, assignment.dueAt, assignment.acceptLateSubmissions);
    if (timing.closed) {
      throw new ConflictException('The due date has passed and late work is not accepted.');
    }

    const existing = await this.prisma.submission.findUnique({
      where: { assignmentId_studentId: { assignmentId: assignment.id, studentId: profile.id } },
      include: { attachments: LIVE_FILES },
    });
    if (existing && !canHandInAgain(existing.status)) throw new ConflictException(REVIEW_STARTED);

    const keep = [...new Set(fields.keepFileIds)];
    const existingFiles = existing?.attachments ?? [];
    if (keep.some((id) => !existingFiles.some((f) => f.id === id))) {
      throw new BadRequestException('A file you chose to keep was not found. Reload the page.');
    }
    if (keep.length + files.length > ASSIGNMENT_MAX_FILES) {
      throw new BadRequestException(`You can hand in at most ${ASSIGNMENT_MAX_FILES} files.`);
    }
    if (!fields.textAnswer && keep.length + files.length === 0) {
      throw new BadRequestException('Write an answer or attach at least one file.');
    }

    // Check every new file before storing any of them.
    const checked = [];
    for (const file of files) {
      const fileName = safeFileName(file.originalname);
      checked.push({
        file,
        fileName,
        type: await checkUploadedFile(file, fileName, ASSIGNMENT_FILE_RULES),
      });
    }
    const prefix = `${assignmentStoragePrefix(assignment)}/submissions/${profile.id}`;
    const stored: { key: string; fileName: string; mimeType: string; size: number }[] = [];
    try {
      for (const { file, fileName, type } of checked) {
        const key = `${prefix}/${randomUUID()}`;
        await this.storage.save(key, file.path, type.mimeType);
        stored.push({ key, fileName, mimeType: type.mimeType, size: file.size });
      }
    } catch (error) {
      await this.assignments.removeStored(stored.map((s) => s.key));
      throw error;
    }

    const removed = existingFiles.filter((f) => !keep.includes(f.id));
    const status = handInStatus(timing.late);
    let submissionId: string;
    try {
      submissionId = await this.prisma.$transaction(async (tx) => {
        let id: string;
        if (existing) {
          // Only while still not reviewed (the teacher may have started in the meantime).
          const updated = await tx.submission.updateMany({
            where: { id: existing.id, status: { in: ['SUBMITTED', 'LATE'] } },
            data: { status, late: timing.late, textAnswer: fields.textAnswer, submittedAt: now },
          });
          if (updated.count === 0) throw new ConflictException(REVIEW_STARTED);
          id = existing.id;
          if (removed.length > 0) {
            await tx.file.updateMany({
              where: { id: { in: removed.map((f) => f.id) } },
              data: { deletedAt: now },
            });
          }
        } else {
          const created = await tx.submission.create({
            data: {
              schoolId: klass.schoolId,
              assignmentId: assignment.id,
              studentId: profile.id,
              status,
              late: timing.late,
              textAnswer: fields.textAnswer,
              submittedAt: now,
            },
          });
          id = created.id;
        }
        if (stored.length > 0) {
          await tx.file.createMany({
            data: stored.map((s) => ({
              schoolId: klass.schoolId,
              ownerId: actor.id,
              classId: klass.id,
              submissionId: id,
              purpose: 'SUBMISSION_ATTACHMENT' as const,
              visibility: 'PRIVATE' as const,
              storageKey: s.key,
              originalName: s.fileName,
              mimeType: s.mimeType,
              sizeBytes: s.size,
            })),
          });
        }
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: existing ? 'submission.resubmit' : 'submission.submit',
            entityType: 'Submission',
            entityId: id,
            after: {
              assignmentId: assignment.id,
              status,
              late: timing.late,
              files: keep.length + stored.length,
              removedFiles: removed.map((f) => f.originalName),
            },
            context,
          },
          tx,
        );
        return id;
      });
    } catch (error) {
      await this.assignments.removeStored(stored.map((s) => s.key));
      if (isUniqueViolation(error)) throw new ConflictException(CHANGED_MEANWHILE);
      throw error;
    }
    await this.assignments.removeStored(removed.map((f) => f.storageKey));

    const row = await this.prisma.submission.findUniqueOrThrow({
      where: { id: submissionId },
      include: { attachments: LIVE_FILES },
    });
    return toMySubmission(row);
  }

  // ── Teacher: review and grade ────────────────────────────────────────

  /** Every actively enrolled student, plus anyone who handed in and has since left the class. */
  async list(actor: AuthUser, classId: string, assignmentId: string): Promise<SubmissionsResponse> {
    const { klass } = await this.access.requireStaff(actor, classId);
    const assignment = await this.assignments.find(klass.id, assignmentId);
    const [enrollments, submissions] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { classId: klass.id, status: 'ACTIVE' },
        include: {
          student: { select: { id: true, user: { select: { name: true, email: true } } } },
        },
      }),
      this.prisma.submission.findMany({
        where: { assignmentId: assignment.id },
        include: SUBMISSION_INCLUDE,
      }),
    ]);
    const enrolled = new Set(enrollments.map((e) => e.student.id));
    const byStudent = new Map(submissions.map((s) => [s.studentId, s]));
    const rows: SubmissionRow[] = enrollments.map((e) => {
      const submission = byStudent.get(e.student.id);
      return {
        student: { id: e.student.id, ...e.student.user, enrolled: true },
        submission: submission
          ? toStaffSubmission(submission, submission.attachments.length)
          : null,
      };
    });
    for (const s of submissions) {
      if (enrolled.has(s.studentId)) continue;
      rows.push({
        student: { id: s.student.id, ...s.student.user, enrolled: false },
        submission: toStaffSubmission(s, s.attachments.length),
      });
    }
    rows.sort((a, b) => a.student.name.localeCompare(b.student.name));
    return {
      assignment: {
        id: assignment.id,
        title: assignment.title,
        maxMarks: toNumber(assignment.maxMarks),
        dueAt: assignment.dueAt?.toISOString() ?? null,
      },
      rows,
    };
  }

  async detail(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    submissionId: string,
  ): Promise<SubmissionDetail> {
    const { klass } = await this.access.requireStaff(actor, classId);
    const assignment = await this.assignments.find(klass.id, assignmentId);
    return this.toDetail(klass.id, await this.findSubmission(assignment.id, submissionId));
  }

  /**
   * ASM-04: the class's teacher saves marks and feedback. S8-1: they stay hidden from the student
   * until returned; returning also records the result.
   */
  async grade(
    actor: AuthUser,
    classId: string,
    assignmentId: string,
    submissionId: string,
    input: GradeSubmissionRequest,
    context: RequestContext,
  ): Promise<SubmissionDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'submission.grade');
    const assignment = await this.assignments.find(klass.id, assignmentId);
    const current = await this.findSubmission(assignment.id, submissionId);
    const maxMarks = toNumber(assignment.maxMarks);
    if (input.marks !== null && !marksWithinMaximum(input.marks, maxMarks)) {
      throw new BadRequestException(`Marks must be between 0 and ${maxMarks}.`);
    }
    const outcome = gradeOutcome(current.status, input);
    if ('error' in outcome) {
      throw current.status === 'RETURNED' && !input.returnToStudent
        ? new ConflictException(outcome.error)
        : new BadRequestException(outcome.error);
    }

    const now = new Date();
    const returning = outcome.status === 'RETURNED';
    await this.prisma.$transaction(async (tx) => {
      // Only if nobody changed it since it was read (e.g. the student handing in again).
      const updated = await tx.submission.updateMany({
        where: { id: current.id, status: current.status, updatedAt: current.updatedAt },
        data: {
          status: outcome.status,
          marks: input.marks,
          feedback: input.feedback,
          gradedAt: input.marks === null ? null : now,
          gradedById: input.marks === null ? null : klass.teacherId,
          returnedAt: returning ? now : null,
        },
      });
      if (updated.count === 0) throw new ConflictException(CHANGED_MEANWHILE);
      if (returning) {
        const result = { marks: input.marks!, maxMarks, publishedAt: now };
        await tx.result.upsert({
          where: { submissionId: current.id },
          create: {
            schoolId: klass.schoolId,
            classId: klass.id,
            studentId: current.studentId,
            source: 'ASSIGNMENT',
            submissionId: current.id,
            ...result,
          },
          update: result,
        });
      }
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: returning ? 'submission.return' : 'submission.grade',
          entityType: 'Submission',
          entityId: current.id,
          before: {
            status: current.status,
            marks: current.marks === null ? null : toNumber(current.marks),
          },
          after: { status: outcome.status, marks: input.marks, feedbackGiven: !!input.feedback },
          context,
        },
        tx,
      );
    });
    if (returning) {
      this.events.publish('AssignmentReturned', {
        submissionId: current.id,
        assignmentId: assignment.id,
        classId: klass.id,
        schoolId: klass.schoolId,
        studentId: current.studentId,
        returnedAt: now.toISOString(),
      });
    }
    return this.toDetail(klass.id, await this.findSubmission(assignment.id, current.id));
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private async findSubmission(
    assignmentId: string,
    submissionId: string,
  ): Promise<SubmissionRowWithFiles> {
    const row = await this.prisma.submission.findFirst({
      where: { id: submissionId, assignmentId },
      include: SUBMISSION_INCLUDE,
    });
    if (!row) throw new NotFoundException(SUBMISSION_NOT_FOUND);
    return row;
  }

  private async toDetail(classId: string, row: SubmissionRowWithFiles): Promise<SubmissionDetail> {
    const enrolled =
      (await this.prisma.enrollment.count({
        where: { classId, studentId: row.studentId, status: 'ACTIVE' },
      })) > 0;
    return {
      ...toStaffSubmission(row, row.attachments.length),
      student: { id: row.student.id, ...row.student.user, enrolled },
      textAnswer: row.textAnswer,
      files: row.attachments.map(toAssignmentFile),
    };
  }
}
