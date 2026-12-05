import type {
  MyAttemptSummary,
  QuestionInput,
  QuestionOption,
  QuestionResult,
  QuizAnswers,
  QuizSummary,
  StaffAttemptSummary,
  StudentQuestion,
  TeacherQuestion,
} from '@dhiyora/types';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import {
  type AnswerKey,
  availability,
  type MarkableQuestion,
  type QuestionMarks,
  sumMarks,
} from './quiz-rules.js';

export const QUIZ_INCLUDE = {
  subject: { select: { id: true, name: true } },
  class: { select: { id: true, name: true, archivedAt: true } },
  questions: { orderBy: { position: 'asc' } },
} satisfies Prisma.QuizInclude;

export type QuizRow = Prisma.QuizGetPayload<{ include: typeof QUIZ_INCLUDE }>;
type QuestionRow = Prisma.QuestionGetPayload<object>;
type AttemptRow = Prisma.QuizAttemptGetPayload<object>;

/** Sorted by closing time (none last), then newest first. */
export const QUIZ_ORDER = [
  { closesAt: { sort: 'asc', nulls: 'last' } },
  { createdAt: 'desc' },
] satisfies Prisma.QuizOrderByWithRelationInput[];

const toNumber = (value: Prisma.Decimal): number => value.toNumber();

// ── Stored question data ───────────────────────────────────────────────
// Questions keep their answer choices and correct answer in JSON columns. They are written only
// by this module (from validated input) and checked again whenever they are read.

const storedOptions = z.array(z.object({ id: z.string(), text: z.string() }));
const storedKey = z.union([
  z.object({ optionId: z.string() }),
  z.object({ value: z.boolean() }),
  z.object({ accepted: z.array(z.string()) }),
]);

/** Option IDs given to multiple-choice answers, in order. */
const OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f'];

/** The JSON columns for a question from validated input. */
export function questionData(input: QuestionInput): {
  options: Prisma.InputJsonValue | typeof Prisma.DbNull;
  correctAnswer: Prisma.InputJsonValue;
} {
  switch (input.type) {
    case 'MULTIPLE_CHOICE': {
      const options = input.options.map((text, i) => ({ id: OPTION_IDS[i]!, text }));
      return { options, correctAnswer: { optionId: options[input.correctOption]!.id } };
    }
    case 'TRUE_FALSE':
      return { options: Prisma.DbNull, correctAnswer: { value: input.correctAnswer } };
    case 'SHORT_ANSWER':
      return { options: Prisma.DbNull, correctAnswer: { accepted: input.acceptedAnswers } };
  }
}

function optionsOf(row: QuestionRow): QuestionOption[] {
  return storedOptions.parse(row.options ?? []);
}

/** The answer key of a stored question, for marking. */
export function answerKey(row: QuestionRow): AnswerKey {
  const key = storedKey.parse(row.correctAnswer);
  switch (row.type) {
    case 'MULTIPLE_CHOICE':
      if (!('optionId' in key)) throw new Error(`Question ${row.id} has no correct option`);
      return {
        type: 'MULTIPLE_CHOICE',
        optionIds: optionsOf(row).map((o) => o.id),
        correctOptionId: key.optionId,
      };
    case 'TRUE_FALSE':
      if (!('value' in key)) throw new Error(`Question ${row.id} has no true/false answer`);
      return { type: 'TRUE_FALSE', correctAnswer: key.value };
    case 'SHORT_ANSWER':
      if (!('accepted' in key)) throw new Error(`Question ${row.id} has no accepted answers`);
      return { type: 'SHORT_ANSWER', acceptedAnswers: key.accepted };
  }
}

export const toMarkable = (row: QuestionRow): MarkableQuestion => ({
  id: row.id,
  marks: toNumber(row.marks),
  key: answerKey(row),
});

/** For the class's teacher and school administrators: with the correct answer. */
export function toTeacherQuestion(row: QuestionRow): TeacherQuestion {
  const base = {
    id: row.id,
    prompt: row.prompt,
    marks: toNumber(row.marks),
    position: row.position,
  };
  const key = answerKey(row);
  switch (key.type) {
    case 'MULTIPLE_CHOICE':
      return {
        ...base,
        type: 'MULTIPLE_CHOICE',
        options: optionsOf(row),
        correctOptionId: key.correctOptionId,
      };
    case 'TRUE_FALSE':
      return { ...base, type: 'TRUE_FALSE', correctAnswer: key.correctAnswer };
    case 'SHORT_ANSWER':
      return { ...base, type: 'SHORT_ANSWER', acceptedAnswers: key.acceptedAnswers };
  }
}

/** For students: built field by field so the correct answer can never be included. */
export function toStudentQuestion(row: QuestionRow): StudentQuestion {
  return {
    id: row.id,
    type: row.type,
    prompt: row.prompt,
    marks: toNumber(row.marks),
    options: row.type === 'MULTIPLE_CHOICE' ? optionsOf(row) : null,
  };
}

/** The correct answer as text, for the review after the quiz closes (S9-4). */
function correctAnswerText(row: QuestionRow): string {
  const key = answerKey(row);
  switch (key.type) {
    case 'MULTIPLE_CHOICE':
      return optionsOf(row).find((o) => o.id === key.correctOptionId)?.text ?? '';
    case 'TRUE_FALSE':
      return key.correctAnswer ? 'True' : 'False';
    case 'SHORT_ANSWER':
      return key.acceptedAnswers.join(' / ');
  }
}

// ── Attempts ───────────────────────────────────────────────────────────

const storedAnswers = z.record(z.string(), z.union([z.string(), z.boolean()]));
const storedMarks = z.record(z.string(), z.object({ marks: z.number(), adjusted: z.boolean() }));

export const answersOf = (row: AttemptRow): QuizAnswers => storedAnswers.parse(row.answers ?? {});

export const marksOf = (row: AttemptRow): QuestionMarks | null =>
  row.questionMarks === null ? null : storedMarks.parse(row.questionMarks);

export function questionResults(questions: QuestionRow[], marks: QuestionMarks): QuestionResult[] {
  return questions.map((q) => {
    const given = marks[q.id] ?? { marks: 0, adjusted: false };
    return {
      questionId: q.id,
      marksAwarded: given.marks,
      correct: given.marks >= toNumber(q.marks),
      correctAnswer: correctAnswerText(q),
      adjusted: given.adjusted,
    };
  });
}

export const scoreOfRow = (row: AttemptRow): number | null =>
  row.score === null ? null : toNumber(row.score);

export function toMyAttemptSummary(row: AttemptRow): MyAttemptSummary {
  return {
    id: row.id,
    attemptNumber: row.attemptNumber,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    submittedAt: row.submittedAt?.toISOString() ?? null,
    score: row.status === 'GRADED' ? scoreOfRow(row) : null,
  };
}

export function toStaffAttemptSummary(row: AttemptRow): StaffAttemptSummary {
  const marks = marksOf(row);
  return {
    ...toMyAttemptSummary(row),
    adjusted: marks !== null && Object.values(marks).some((m) => m.adjusted),
  };
}

// ── Quizzes ────────────────────────────────────────────────────────────

export const totalMarksOf = (questions: QuestionRow[]): number =>
  sumMarks(questions.map((q) => toNumber(q.marks)));

export function toQuizSummary(row: QuizRow, now = new Date()): QuizSummary {
  return {
    id: row.id,
    classId: row.classId,
    title: row.title,
    description: row.description ?? '',
    subject: row.subject,
    timeLimitMinutes: row.timeLimitSeconds === null ? null : row.timeLimitSeconds / 60,
    opensAt: row.opensAt?.toISOString() ?? null,
    closesAt: row.closesAt?.toISOString() ?? null,
    maxAttempts: row.maxAttempts,
    status: row.status,
    availability: availability(now, row.opensAt, row.closesAt),
    questionCount: row.questions.length,
    totalMarks: totalMarksOf(row.questions),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
