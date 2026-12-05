/**
 * Quizzes and assessments (Phase 1.9, Sprint 9). Contracts for /api/classes/:classId/quizzes/...
 * and /api/me/(teaching-)quizzes. Timing, attempt limits and marking are decided by the API;
 * the browser only sends the teacher's questions and the student's answers.
 */
import type { SubmissionStudent } from './assignments.js';

export type QuizStatus = 'DRAFT' | 'PUBLISHED';
export type QuestionType = 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'SHORT_ANSWER';

/**
 * IN_PROGRESS: started, answers can still be saved. GRADED: submitted (by the student or
 * automatically when time ran out, S9-2) and marked by the server (S9-1). SUBMITTED is not used:
 * every question type is marked as soon as the attempt ends.
 */
export type QuizAttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED';

/** Upcoming: not open yet. Open: attempts can be started. Closed: the closing time has passed. */
export type QuizAvailability = 'upcoming' | 'open' | 'closed';

export interface QuestionOption {
  id: string;
  text: string;
}

/** A question as students see it: never with the correct answer. */
export interface StudentQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  marks: number;
  /** Multiple choice only. */
  options: QuestionOption[] | null;
}

interface TeacherQuestionBase {
  id: string;
  prompt: string;
  marks: number;
  position: number;
}

/** A question as the class's teacher and school administrators see it, with its answer. */
export type TeacherQuestion =
  | (TeacherQuestionBase & {
      type: 'MULTIPLE_CHOICE';
      options: QuestionOption[];
      correctOptionId: string;
    })
  | (TeacherQuestionBase & { type: 'TRUE_FALSE'; correctAnswer: boolean })
  | (TeacherQuestionBase & { type: 'SHORT_ANSWER'; acceptedAnswers: string[] });

/** POST and PUT .../questions: multiple choice options are given in order with the correct index. */
export type QuestionInput =
  | {
      type: 'MULTIPLE_CHOICE';
      prompt: string;
      marks: number;
      options: string[];
      correctOption: number;
    }
  | { type: 'TRUE_FALSE'; prompt: string; marks: number; correctAnswer: boolean }
  | { type: 'SHORT_ANSWER'; prompt: string; marks: number; acceptedAnswers: string[] };

/** An answer: the option ID (multiple choice), true/false, or the typed text (short answer). */
export type QuizAnswer = string | boolean;

/** Answers keyed by question ID. */
export type QuizAnswers = Record<string, QuizAnswer>;

export interface QuizSummary {
  id: string;
  classId: string;
  title: string;
  description: string;
  subject: { id: string; name: string } | null;
  /** Null: no time limit (the closing time still applies). */
  timeLimitMinutes: number | null;
  opensAt: string | null;
  closesAt: string | null;
  maxAttempts: number;
  status: QuizStatus;
  availability: QuizAvailability;
  questionCount: number;
  totalMarks: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Attempt counts for the class's teacher and school administrators. */
export interface QuizCounts {
  /** Students actively enrolled in the class. */
  students: number;
  /** Students who finished at least one attempt. */
  completed: number;
  /** Attempts in progress now. */
  inProgress: number;
}

/** The student's own attempt in lists. The score is shown as soon as it is submitted (S9-4). */
export interface MyAttemptSummary {
  id: string;
  attemptNumber: number;
  status: QuizAttemptStatus;
  startedAt: string;
  submittedAt: string | null;
  score: number | null;
}

/** The student's standing in a quiz. */
export interface MyQuizProgress {
  attempts: MyAttemptSummary[];
  /** The attempt still in progress, if any (only one at a time, S9-3). */
  inProgressId: string | null;
  attemptsLeft: number;
  /** Highest score of the finished attempts: it is the one that counts (S9-3). */
  bestScore: number | null;
  /** The student may start an attempt now. */
  canStart: boolean;
}

/** GET /api/classes/:classId/quizzes/:quizId */
export interface QuizDetail extends QuizSummary {
  class: { id: string; name: string; archived: boolean };
  viewerRole: 'teach' | 'administer' | 'student';
  /** For the class's teacher and school administrators; null for students. */
  questions: TeacherQuestion[] | null;
  counts: QuizCounts | null;
  /** For students; null for staff. */
  mine: MyQuizProgress | null;
}

/** Teacher lists: the quiz with its class and counts. */
export interface TeacherQuiz extends QuizSummary {
  class: { id: string; name: string };
  counts: QuizCounts;
}

/** Student lists: the quiz with its class and the student's standing. */
export interface StudentQuiz extends QuizSummary {
  class: { id: string; name: string };
  mine: MyQuizProgress;
}

export type ClassQuizzesResponse =
  | { viewerRole: 'teach' | 'administer'; quizzes: TeacherQuiz[] }
  | { viewerRole: 'student'; quizzes: StudentQuiz[] };

export interface QuizResponse {
  quiz: QuizDetail;
}

export interface TeacherQuizzesResponse {
  quizzes: TeacherQuiz[];
}

export interface StudentQuizzesResponse {
  quizzes: StudentQuiz[];
}

/** POST /api/classes/:classId/quizzes — always saved as a draft. */
export interface CreateQuizRequest {
  title: string;
  description?: string;
  subjectId?: string | null;
  timeLimitMinutes?: number | null;
  opensAt?: string | null;
  closesAt?: string | null;
  maxAttempts?: number;
}

/**
 * PATCH /api/classes/:classId/quizzes/:quizId. Once published only the title, description and
 * closing time can change (S9-5).
 */
export type UpdateQuizRequest = Partial<CreateQuizRequest>;

/** POST .../questions/:questionId/move */
export interface MoveQuestionRequest {
  direction: 'up' | 'down';
}

// ── Attempts ───────────────────────────────────────────────────────────

/** Marks given for one question once the attempt is marked. */
export interface QuestionResult {
  questionId: string;
  marksAwarded: number;
  /** Full marks. */
  correct: boolean;
  /** The correct answer as text: the option, "True"/"False" or the accepted answers. */
  correctAnswer: string;
  /** The teacher changed the marks (short answers, S9-1). */
  adjusted: boolean;
}

/** The student's attempt: GET, PUT answers and POST submit return it. */
export interface AttemptView {
  id: string;
  quizId: string;
  classId: string;
  quizTitle: string;
  attemptNumber: number;
  status: QuizAttemptStatus;
  startedAt: string;
  /** When the attempt ends: start + time limit, never later than the closing time (S9-2). */
  deadlineAt: string | null;
  submittedAt: string | null;
  /** The server's clock, so the countdown does not depend on the device's clock. */
  serverNow: string;
  questions: StudentQuestion[];
  answers: QuizAnswers;
  totalMarks: number;
  /** Shown once submitted (S9-4). */
  score: number | null;
  /** Per-question results and correct answers: only after the quiz closes (S9-4). */
  review: QuestionResult[] | null;
}

export interface AttemptResponse {
  attempt: AttemptView;
}

/** PUT .../attempts/:attemptId/answers and POST .../submit. */
export interface SaveAnswersRequest {
  answers: Record<string, QuizAnswer | null>;
}

/** One attempt in the teacher's list. */
export interface StaffAttemptSummary {
  id: string;
  attemptNumber: number;
  status: QuizAttemptStatus;
  startedAt: string;
  submittedAt: string | null;
  score: number | null;
  /** The teacher changed some marks. */
  adjusted: boolean;
}

export interface QuizAttemptRow {
  student: SubmissionStudent;
  attempts: StaffAttemptSummary[];
  bestScore: number | null;
}

/** GET .../quizzes/:quizId/attempts */
export interface QuizAttemptsResponse {
  quiz: { id: string; title: string; totalMarks: number; maxAttempts: number };
  rows: QuizAttemptRow[];
}

/** GET .../attempts/:attemptId as the class's teacher or a school administrator. */
export interface StaffAttemptDetail extends StaffAttemptSummary {
  student: SubmissionStudent;
  quiz: { id: string; title: string; totalMarks: number };
  deadlineAt: string | null;
  questions: TeacherQuestion[];
  answers: QuizAnswers;
  /** Null while the attempt is in progress. */
  results: QuestionResult[] | null;
}

export interface StaffAttemptResponse {
  attempt: StaffAttemptDetail;
}

/** PUT .../attempts/:attemptId/marks: new marks for short-answer questions (S9-1). */
export interface AdjustMarksRequest {
  marks: Record<string, number>;
}
