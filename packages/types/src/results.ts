/**
 * Results (Sprint 9, S9-6): returned assignment marks and quiz scores, read-only.
 * Contracts for /api/classes/:classId/results and /api/me/results.
 */
import type { SubmissionStudent } from './assignments.js';

export type ResultKind = 'assignment' | 'quiz';

/** An assignment or quiz of the class (a column of the teacher's table). */
export interface ResultItem {
  id: string;
  kind: ResultKind;
  title: string;
  maxMarks: number;
  /** Due date (assignments) or closing time (quizzes). */
  date: string | null;
}

export interface ClassResultsRow {
  student: SubmissionStudent;
  /** Marks keyed by item ID: returned marks, or the best quiz score (S9-3); null when none yet. */
  marks: Record<string, number | null>;
}

/** GET /api/classes/:classId/results — the class's teacher and school administrators. */
export interface ClassResultsResponse {
  class: { id: string; name: string };
  items: ResultItem[];
  rows: ClassResultsRow[];
}

/** One of the student's own results. */
export interface MyResult extends ResultItem {
  marks: number;
  /** When it was returned (assignments) or marked (quizzes). */
  publishedAt: string | null;
}

export interface MyClassResults {
  class: { id: string; name: string };
  results: MyResult[];
}

/** GET /api/me/results — the student's results in the classes they are enrolled in. */
export interface MyResultsResponse {
  classes: MyClassResults[];
}
