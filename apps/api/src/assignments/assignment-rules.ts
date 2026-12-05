import type { SubmissionStatus } from '@dhiyora/types';

/**
 * The rules of Phase 1.8 as plain functions, so they are unit-tested apart from the database.
 * Every time comes from the server's clock, never from the browser (S8-2).
 */

export interface HandInTiming {
  /** Handed in after the due date. */
  late: boolean;
  /** The due date has passed and the assignment does not accept late work. */
  closed: boolean;
}

/** S8-2: late work is accepted (and marked late) unless the assignment says otherwise. */
export function handInTiming(
  now: Date,
  dueAt: Date | null,
  acceptLateSubmissions: boolean,
): HandInTiming {
  const late = dueAt !== null && now.getTime() > dueAt.getTime();
  return { late, closed: late && !acceptLateSubmissions };
}

/** S8-3: a student may hand in again until the teacher starts reviewing the work. */
export function canHandInAgain(status: SubmissionStatus): boolean {
  return status === 'SUBMITTED' || status === 'LATE';
}

/** The status a submission gets when handed in. */
export function handInStatus(late: boolean): SubmissionStatus {
  return late ? 'LATE' : 'SUBMITTED';
}

export interface GradeInput {
  marks: number | null;
  feedback: string | null;
  returnToStudent: boolean;
}

export type GradeOutcome = { status: SubmissionStatus } | { error: string };

/**
 * The status after the teacher saves a review (S8-1):
 * returned → RETURNED (marks required); marks saved → GRADED (hidden from the student);
 * feedback only → UNDER_REVIEW. Returned work can only be updated by returning it again.
 */
export function gradeOutcome(current: SubmissionStatus, input: GradeInput): GradeOutcome {
  if (input.returnToStudent) {
    return input.marks === null
      ? { error: 'Enter marks before returning the work.' }
      : { status: 'RETURNED' };
  }
  if (current === 'RETURNED') {
    return {
      error: 'This work has already been returned. Use “Save and return” to update the grade.',
    };
  }
  if (input.marks !== null) return { status: 'GRADED' };
  if (input.feedback !== null) return { status: 'UNDER_REVIEW' };
  return { error: 'Enter marks or feedback.' };
}

/** Marks must be between 0 and the assignment's maximum. */
export function marksWithinMaximum(marks: number, maxMarks: number): boolean {
  return marks >= 0 && marks <= maxMarks;
}

/** S8-1: students see marks and feedback only once the work is returned. */
export function visibleToStudent(status: SubmissionStatus): boolean {
  return status === 'RETURNED';
}
