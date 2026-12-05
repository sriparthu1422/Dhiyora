/**
 * Assignments and submissions (Phase 1.8, Sprint 8). Contracts for
 * /api/classes/:classId/assignments/... and /api/me/(teaching-)assignments.
 */
import type { MaterialKind } from './materials.js';

export type AssignmentStatus = 'DRAFT' | 'PUBLISHED';

/**
 * SUBMITTED / LATE: handed in, not yet reviewed (the student may still hand in again, S8-3).
 * UNDER_REVIEW: the teacher saved feedback without marks. GRADED: marks saved, not yet returned.
 * RETURNED: marks and feedback released to the student (S8-1).
 */
export type SubmissionStatus = 'SUBMITTED' | 'LATE' | 'UNDER_REVIEW' | 'GRADED' | 'RETURNED';

/** A file attached to an assignment (by the teacher) or to a submission (by the student). */
export interface AssignmentFile {
  id: string;
  fileName: string;
  mimeType: string;
  kind: MaterialKind;
  sizeBytes: number;
  /** Browsers can show it without downloading (PDF and images). */
  viewable: boolean;
  createdAt: string;
}

export interface AssignmentSummary {
  id: string;
  classId: string;
  title: string;
  instructions: string;
  subject: { id: string; name: string } | null;
  dueAt: string | null;
  maxMarks: number;
  acceptLateSubmissions: boolean;
  status: AssignmentStatus;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Submission counts shown to the class's teacher and school administrators. */
export interface AssignmentCounts {
  /** Students actively enrolled in the class. */
  students: number;
  /** Submissions handed in (from any student, including students who later left the class). */
  submitted: number;
  /** Handed in and not yet returned. */
  toReturn: number;
  returned: number;
}

/**
 * The student's own submission. Marks and feedback are null until the teacher returns the work
 * (S8-1), even when they have been saved.
 */
export interface MySubmission {
  id: string;
  status: SubmissionStatus;
  late: boolean;
  submittedAt: string;
  textAnswer: string | null;
  files: AssignmentFile[];
  marks: number | null;
  feedback: string | null;
  returnedAt: string | null;
}

/** GET /api/classes/:classId/assignments/:assignmentId */
export interface AssignmentDetail extends AssignmentSummary {
  class: { id: string; name: string; archived: boolean };
  attachments: AssignmentFile[];
  viewerRole: 'teach' | 'administer' | 'student';
  /** For the class's teacher and school administrators; null for students. */
  counts: AssignmentCounts | null;
  /** For students: their submission, or null when they have not handed in. */
  mySubmission: MySubmission | null;
  /** For students: the due date has passed and late work is not accepted. */
  closed: boolean;
}

/** An assignment in a list for the class's teacher or a school administrator. */
export interface TeacherAssignment extends AssignmentSummary {
  class: { id: string; name: string };
  attachmentCount: number;
  counts: AssignmentCounts;
}

/** The student's view of their submission in a list (no answer text or files). */
export interface MySubmissionSummary {
  status: SubmissionStatus;
  late: boolean;
  submittedAt: string;
  /** Null until returned (S8-1). */
  marks: number | null;
  returnedAt: string | null;
}

/** A published assignment in a list for an enrolled student. */
export interface StudentAssignment extends AssignmentSummary {
  class: { id: string; name: string };
  attachmentCount: number;
  submission: MySubmissionSummary | null;
  closed: boolean;
}

export interface TeacherAssignmentsResponse {
  assignments: TeacherAssignment[];
}

export interface StudentAssignmentsResponse {
  assignments: StudentAssignment[];
}

/** GET /api/classes/:classId/assignments — the shape depends on the viewer. */
export type ClassAssignmentsResponse =
  | { viewerRole: 'teach' | 'administer'; assignments: TeacherAssignment[] }
  | { viewerRole: 'student'; assignments: StudentAssignment[] };

export interface AssignmentResponse {
  assignment: AssignmentDetail;
}

export interface AssignmentFileResponse {
  file: AssignmentFile;
}

/** POST /api/classes/:classId/assignments (always saved as a draft). */
export interface CreateAssignmentRequest {
  title: string;
  /** Defaults to empty (the teacher may give instructions in an attached file). */
  instructions?: string;
  subjectId?: string | null;
  /** ISO 8601 date and time with an offset; must be in the future. */
  dueAt?: string | null;
  maxMarks: number;
  acceptLateSubmissions?: boolean;
}

/** PATCH /api/classes/:classId/assignments/:assignmentId */
export type UpdateAssignmentRequest = Partial<CreateAssignmentRequest>;

// ── Teacher: submissions ────────────────────────────────────────────

export interface SubmissionStudent {
  /** The student's profile ID in the class's school. */
  id: string;
  name: string;
  email: string;
  /** Still actively enrolled in the class. */
  enrolled: boolean;
}

export interface StaffSubmissionSummary {
  id: string;
  status: SubmissionStatus;
  late: boolean;
  submittedAt: string;
  marks: number | null;
  feedback: string | null;
  gradedAt: string | null;
  returnedAt: string | null;
  fileCount: number;
}

/** A row of the teacher's submissions list: every enrolled student, and anyone who handed in. */
export interface SubmissionRow {
  student: SubmissionStudent;
  submission: StaffSubmissionSummary | null;
}

export interface SubmissionsResponse {
  assignment: { id: string; title: string; maxMarks: number; dueAt: string | null };
  rows: SubmissionRow[];
}

export interface SubmissionDetail extends StaffSubmissionSummary {
  student: SubmissionStudent;
  textAnswer: string | null;
  files: AssignmentFile[];
}

export interface SubmissionResponse {
  submission: SubmissionDetail;
}

/** PUT /api/classes/:classId/assignments/:assignmentId/submissions/:submissionId/grade */
export interface GradeSubmissionRequest {
  /** From 0 to the assignment's maximum, at most 2 decimal places; null to save feedback only. */
  marks: number | null;
  feedback: string | null;
  /** Release the marks and feedback to the student (S8-1); requires marks. */
  returnToStudent: boolean;
}

/**
 * Text fields of POST /api/classes/:classId/assignments/:assignmentId/submission (multipart, with
 * up to 5 new files in `files`). `keepFileIds` lists files of an earlier hand-in to keep.
 */
export interface SubmitAssignmentFields {
  textAnswer?: string | null;
  keepFileIds?: string[];
}

export interface MySubmissionResponse {
  submission: MySubmission;
}
