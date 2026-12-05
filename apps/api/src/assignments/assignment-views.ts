import type {
  AssignmentCounts,
  AssignmentFile,
  AssignmentSummary,
  MySubmission,
  MySubmissionSummary,
  StaffSubmissionSummary,
} from '@dhiyora/types';
import { materialTypeForMime } from '@dhiyora/validation';
import type { Prisma } from '../generated/prisma/client.js';
import { visibleToStudent } from './assignment-rules.js';

/** Files that are still there (removed files keep their row for the audit history). */
export const LIVE_FILES = {
  where: { deletedAt: null },
  orderBy: { createdAt: 'asc' },
} satisfies Prisma.Assignment$attachmentsArgs;

export const ASSIGNMENT_INCLUDE = {
  subject: { select: { id: true, name: true } },
  class: { select: { id: true, name: true, archivedAt: true } },
  attachments: LIVE_FILES,
} satisfies Prisma.AssignmentInclude;

export type AssignmentRow = Prisma.AssignmentGetPayload<{ include: typeof ASSIGNMENT_INCLUDE }>;

export const SUBMISSION_INCLUDE = {
  attachments: LIVE_FILES,
  student: { select: { id: true, user: { select: { name: true, email: true } } } },
} satisfies Prisma.SubmissionInclude;

export type SubmissionRowWithFiles = Prisma.SubmissionGetPayload<{
  include: typeof SUBMISSION_INCLUDE;
}>;

type FileRow = Prisma.FileGetPayload<object>;
type SubmissionFields = Prisma.SubmissionGetPayload<object>;

/** Prisma returns decimals as Decimal objects; the API sends plain numbers. */
export const toNumber = (value: Prisma.Decimal): number => value.toNumber();

/** Sorted by due date (no due date last), then newest first. */
export const ASSIGNMENT_ORDER = [
  { dueAt: { sort: 'asc', nulls: 'last' } },
  { createdAt: 'desc' },
] satisfies Prisma.AssignmentOrderByWithRelationInput[];

export function toAssignmentFile(row: FileRow): AssignmentFile {
  const type = materialTypeForMime(row.mimeType);
  return {
    id: row.id,
    fileName: row.originalName,
    mimeType: row.mimeType,
    kind: type?.kind ?? 'document',
    sizeBytes: row.sizeBytes,
    viewable: type?.viewable ?? false,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toAssignmentSummary(row: AssignmentRow): AssignmentSummary {
  return {
    id: row.id,
    classId: row.classId,
    title: row.title,
    instructions: row.instructions,
    subject: row.subject,
    dueAt: row.dueAt?.toISOString() ?? null,
    maxMarks: toNumber(row.maxMarks),
    acceptLateSubmissions: row.acceptLateSubmissions,
    status: row.status,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const emptyCounts = (students = 0): AssignmentCounts => ({
  students,
  submitted: 0,
  toReturn: 0,
  returned: 0,
});

/** S8-1: marks and feedback stay hidden from the student until the work is returned. */
export function toMySubmission(row: SubmissionFields & { attachments: FileRow[] }): MySubmission {
  const visible = visibleToStudent(row.status);
  return {
    id: row.id,
    status: row.status,
    late: row.late,
    submittedAt: row.submittedAt.toISOString(),
    textAnswer: row.textAnswer,
    files: row.attachments.map(toAssignmentFile),
    marks: visible && row.marks !== null ? toNumber(row.marks) : null,
    feedback: visible ? row.feedback : null,
    returnedAt: visible ? (row.returnedAt?.toISOString() ?? null) : null,
  };
}

export function toMySubmissionSummary(row: SubmissionFields): MySubmissionSummary {
  const visible = visibleToStudent(row.status);
  return {
    status: row.status,
    late: row.late,
    submittedAt: row.submittedAt.toISOString(),
    marks: visible && row.marks !== null ? toNumber(row.marks) : null,
    returnedAt: visible ? (row.returnedAt?.toISOString() ?? null) : null,
  };
}

export function toStaffSubmission(
  row: SubmissionFields,
  fileCount: number,
): StaffSubmissionSummary {
  return {
    id: row.id,
    status: row.status,
    late: row.late,
    submittedAt: row.submittedAt.toISOString(),
    marks: row.marks === null ? null : toNumber(row.marks),
    feedback: row.feedback,
    gradedAt: row.gradedAt?.toISOString() ?? null,
    returnedAt: row.returnedAt?.toISOString() ?? null,
    fileCount,
  };
}
