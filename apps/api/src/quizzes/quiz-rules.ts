import type { QuizAnswer, QuizAnswers, QuizAvailability } from '@dhiyora/types';
import { normaliseShortAnswer } from '@dhiyora/validation';

/**
 * The rules of Phase 1.9 as plain functions, so they are unit-tested apart from the database.
 * Every time comes from the server's clock and every mark is computed here, never in the browser.
 */

/** S9-2: answers that arrive up to 10 seconds after the deadline still count (network delay). */
export const NETWORK_GRACE_MS = 10_000;

/** The correct answer of a question, as stored on the server. */
export type AnswerKey =
  | { type: 'MULTIPLE_CHOICE'; optionIds: string[]; correctOptionId: string }
  | { type: 'TRUE_FALSE'; correctAnswer: boolean }
  | { type: 'SHORT_ANSWER'; acceptedAnswers: string[] };

export interface MarkableQuestion {
  id: string;
  marks: number;
  key: AnswerKey;
}

/** Marks given for one question. `adjusted`: changed by the teacher (S9-1). */
// A type alias (not an interface) so it can be stored in a JSON column.
export type QuestionMark = {
  marks: number;
  adjusted: boolean;
};

export type QuestionMarks = Record<string, QuestionMark>;

/** Marks are kept to 2 decimal places (Decimal(7, 2)). */
export const roundMarks = (value: number): number => Math.round(value * 100) / 100;

export const sumMarks = (values: number[]): number => roundMarks(values.reduce((a, b) => a + b, 0));

export function availability(
  now: Date,
  opensAt: Date | null,
  closesAt: Date | null,
): QuizAvailability {
  if (closesAt && now.getTime() >= closesAt.getTime()) return 'closed';
  if (opensAt && now.getTime() < opensAt.getTime()) return 'upcoming';
  return 'open';
}

/**
 * S9-2: an attempt ends at the start time plus the time limit, and never later than the quiz's
 * closing time. It is worked out from the quiz's current closing time, so changing that time
 * also moves the end of attempts in progress.
 */
export function attemptDeadline(
  startedAt: Date,
  timeLimitSeconds: number | null,
  closesAt: Date | null,
): Date | null {
  const byLimit =
    timeLimitSeconds === null ? null : new Date(startedAt.getTime() + timeLimitSeconds * 1000);
  if (byLimit && closesAt) return byLimit < closesAt ? byLimit : closesAt;
  return byLimit ?? closesAt;
}

/** Answers can still be saved or submitted (within the network grace). */
export function acceptsAnswers(now: Date, deadline: Date | null): boolean {
  return deadline === null || now.getTime() <= deadline.getTime() + NETWORK_GRACE_MS;
}

/** The time is up and the grace has passed: the server submits the saved answers (S9-2). */
export function isOverdue(now: Date, deadline: Date | null): boolean {
  return !acceptsAnswers(now, deadline);
}

/** S9-4: per-question results and correct answers are shown once the quiz has closed. */
export function canReview(now: Date, closesAt: Date | null): boolean {
  return closesAt !== null && now.getTime() >= closesAt.getTime();
}

/** The answer has the right shape for the question (an option of it, true/false, or text). */
export function fitsQuestion(key: AnswerKey, answer: QuizAnswer): boolean {
  switch (key.type) {
    case 'MULTIPLE_CHOICE':
      return typeof answer === 'string' && key.optionIds.includes(answer);
    case 'TRUE_FALSE':
      return typeof answer === 'boolean';
    case 'SHORT_ANSWER':
      return typeof answer === 'string';
  }
}

/** Full marks for a correct answer, none otherwise. S9-1: short answers by accepted answers. */
export function markQuestion(question: MarkableQuestion, answer: QuizAnswer | undefined): number {
  if (answer === undefined) return 0;
  const { key } = question;
  let correct: boolean;
  switch (key.type) {
    case 'MULTIPLE_CHOICE':
      correct = answer === key.correctOptionId;
      break;
    case 'TRUE_FALSE':
      correct = answer === key.correctAnswer;
      break;
    case 'SHORT_ANSWER':
      correct =
        typeof answer === 'string' &&
        answer.trim() !== '' &&
        key.acceptedAnswers.some(
          (accepted) => normaliseShortAnswer(accepted) === normaliseShortAnswer(answer),
        );
      break;
  }
  return correct ? question.marks : 0;
}

/** Marks every question of an attempt and adds them up. */
export function markAttempt(
  questions: MarkableQuestion[],
  answers: QuizAnswers,
): { questionMarks: QuestionMarks; score: number } {
  const questionMarks: QuestionMarks = {};
  for (const question of questions) {
    questionMarks[question.id] = {
      marks: markQuestion(question, answers[question.id]),
      adjusted: false,
    };
  }
  return { questionMarks, score: scoreOf(questionMarks) };
}

export const scoreOf = (questionMarks: QuestionMarks): number =>
  sumMarks(Object.values(questionMarks).map((m) => m.marks));

/**
 * S9-1: the teacher changes the marks of short-answer questions. Returns an error message for a
 * question that is not a short answer or marks outside 0 to the question's marks.
 */
export function adjustMarks(
  questions: MarkableQuestion[],
  current: QuestionMarks,
  changes: Record<string, number>,
): { questionMarks: QuestionMarks; score: number } | { error: string } {
  const next: QuestionMarks = { ...current };
  for (const [questionId, marks] of Object.entries(changes)) {
    const question = questions.find((q) => q.id === questionId);
    if (!question) return { error: 'A question was not found. Reload the page.' };
    if (question.key.type !== 'SHORT_ANSWER') {
      return { error: 'Only short-answer marks can be changed.' };
    }
    if (marks < 0 || marks > question.marks) {
      return { error: `Marks must be between 0 and ${question.marks}.` };
    }
    const before = current[questionId];
    if (before && before.marks === marks) continue;
    next[questionId] = { marks, adjusted: true };
  }
  return { questionMarks: next, score: scoreOf(next) };
}

/** S9-3: the highest finished score counts. */
export function bestScore(scores: (number | null)[]): number | null {
  const finished = scores.filter((s): s is number => s !== null);
  return finished.length === 0 ? null : Math.max(...finished);
}

/**
 * S9-3: an attempt may be started while the quiz is open, no attempt is in progress, the student
 * has attempts left, and there is still time before the quiz closes.
 */
export function startRefusal(input: {
  now: Date;
  opensAt: Date | null;
  closesAt: Date | null;
  maxAttempts: number;
  attemptsUsed: number;
  inProgress: boolean;
}): string | null {
  const state = availability(input.now, input.opensAt, input.closesAt);
  if (state === 'upcoming') return 'This quiz has not opened yet.';
  if (state === 'closed') return 'This quiz has closed.';
  if (input.inProgress) return 'You already have an attempt in progress.';
  if (input.attemptsUsed >= input.maxAttempts) return 'You have no attempts left.';
  return null;
}
