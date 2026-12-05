import type {
  AdjustMarksRequest,
  CreateQuizRequest,
  MoveQuestionRequest,
  QuestionInput,
  SaveAnswersRequest,
  UpdateQuizRequest,
} from '@dhiyora/types';
import { z } from 'zod';
import { assignmentTitleSchema, hasAtMostTwoDecimals } from './assignments.js';

/** Quiz limits approved with the Sprint 9 plan (S9-L). */
export const QUIZ_MAX_QUESTIONS = 100;
export const QUIZ_MAX_ATTEMPTS = 5;
export const QUIZ_MAX_TIME_LIMIT_MINUTES = 300;
export const QUESTION_MIN_MARKS = 0.5;
export const QUESTION_MAX_MARKS = 100;
export const QUESTION_PROMPT_MAX_LENGTH = 2000;
export const QUESTION_MIN_OPTIONS = 2;
export const QUESTION_MAX_OPTIONS = 6;
export const QUESTION_OPTION_MAX_LENGTH = 500;
export const SHORT_ANSWER_MAX_ACCEPTED = 5;
export const SHORT_ANSWER_MAX_LENGTH = 200;
/** Longest answer a student may type to a short-answer question. */
export const STUDENT_ANSWER_MAX_LENGTH = 500;

const TWO_DECIMALS = 'Use at most 2 decimal places';

/**
 * S9-1: short answers are compared without regard to capital letters, extra spaces or accent
 * encoding: "  Photo  Synthesis " matches "photo synthesis".
 */
export function normaliseShortAnswer(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
}

export const quizTitleSchema = assignmentTitleSchema;

export const quizDescriptionSchema = z.string().trim().max(5000, 'Use at most 5000 characters');

const timeLimitSchema = z
  .number({ message: 'Enter the time limit in minutes' })
  .int('Use whole minutes')
  .min(1, 'Use at least 1 minute')
  .max(QUIZ_MAX_TIME_LIMIT_MINUTES, `Use at most ${QUIZ_MAX_TIME_LIMIT_MINUTES} minutes`)
  .nullable()
  .optional();

const maxAttemptsSchema = z
  .number({ message: 'Enter the number of attempts' })
  .int('Use a whole number')
  .min(1, 'Allow at least 1 attempt')
  .max(QUIZ_MAX_ATTEMPTS, `Allow at most ${QUIZ_MAX_ATTEMPTS} attempts`)
  .optional();

const dateTimeSchema = z.iso
  .datetime({ offset: true, message: 'Enter a valid date and time' })
  .nullable()
  .optional();

const optionalId = z
  .string()
  .trim()
  .max(64)
  .nullable()
  .optional()
  .transform((value) => (value === '' ? null : value));

/** Opening must come before closing when both are given (the API also checks stored values). */
export function opensBeforeCloses(value: {
  opensAt?: string | null;
  closesAt?: string | null;
}): boolean {
  if (!value.opensAt || !value.closesAt) return true;
  return new Date(value.opensAt).getTime() < new Date(value.closesAt).getTime();
}

const OPENS_BEFORE_CLOSES = {
  message: 'The quiz must open before it closes',
  path: ['closesAt'],
};

const quizFields = {
  title: quizTitleSchema,
  description: quizDescriptionSchema.default(''),
  subjectId: optionalId,
  timeLimitMinutes: timeLimitSchema,
  opensAt: dateTimeSchema,
  closesAt: dateTimeSchema,
  maxAttempts: maxAttemptsSchema,
};

/** POST /api/classes/:classId/quizzes */
export const createQuizSchema = z
  .object(quizFields)
  .refine(opensBeforeCloses, OPENS_BEFORE_CLOSES) satisfies z.ZodType<CreateQuizRequest, unknown>;

/** PATCH /api/classes/:classId/quizzes/:quizId */
export const updateQuizSchema = z
  .object({
    ...quizFields,
    title: quizTitleSchema.optional(),
    description: quizDescriptionSchema.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'Nothing to update',
  })
  .refine(opensBeforeCloses, OPENS_BEFORE_CLOSES) satisfies z.ZodType<UpdateQuizRequest, unknown>;

// ── Questions ──────────────────────────────────────────────────────────

export const questionMarksSchema = z
  .number({ message: 'Enter the marks' })
  .min(QUESTION_MIN_MARKS, `Use at least ${QUESTION_MIN_MARKS}`)
  .max(QUESTION_MAX_MARKS, `Use at most ${QUESTION_MAX_MARKS}`)
  .refine(hasAtMostTwoDecimals, TWO_DECIMALS);

const promptSchema = z
  .string()
  .trim()
  .min(1, 'Enter the question')
  .max(QUESTION_PROMPT_MAX_LENGTH, `Use at most ${QUESTION_PROMPT_MAX_LENGTH} characters`);

const optionTextSchema = z
  .string()
  .trim()
  .min(1, 'Enter the answer choice')
  .max(QUESTION_OPTION_MAX_LENGTH, `Use at most ${QUESTION_OPTION_MAX_LENGTH} characters`);

const acceptedAnswerSchema = z
  .string()
  .trim()
  .min(1, 'Enter the accepted answer')
  .max(SHORT_ANSWER_MAX_LENGTH, `Use at most ${SHORT_ANSWER_MAX_LENGTH} characters`);

const distinct = (values: string[]) =>
  new Set(values.map(normaliseShortAnswer)).size === values.length;

/** POST .../questions and PUT .../questions/:questionId */
export const questionInputSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('MULTIPLE_CHOICE'),
      prompt: promptSchema,
      marks: questionMarksSchema,
      options: z
        .array(optionTextSchema)
        .min(QUESTION_MIN_OPTIONS, `Give at least ${QUESTION_MIN_OPTIONS} answer choices`)
        .max(QUESTION_MAX_OPTIONS, `Give at most ${QUESTION_MAX_OPTIONS} answer choices`)
        .refine(distinct, 'Each answer choice must be different'),
      correctOption: z.number({ message: 'Choose the correct answer' }).int().min(0),
    })
    .refine((value) => value.correctOption < value.options.length, {
      message: 'Choose the correct answer',
      path: ['correctOption'],
    }),
  z.object({
    type: z.literal('TRUE_FALSE'),
    prompt: promptSchema,
    marks: questionMarksSchema,
    correctAnswer: z.boolean({ message: 'Choose the correct answer' }),
  }),
  z.object({
    type: z.literal('SHORT_ANSWER'),
    prompt: promptSchema,
    marks: questionMarksSchema,
    acceptedAnswers: z
      .array(acceptedAnswerSchema)
      .min(1, 'Give at least one accepted answer')
      .max(SHORT_ANSWER_MAX_ACCEPTED, `Give at most ${SHORT_ANSWER_MAX_ACCEPTED} accepted answers`)
      .refine(distinct, 'Each accepted answer must be different'),
  }),
]) satisfies z.ZodType<QuestionInput, unknown>;

/** POST .../questions/:questionId/move */
export const moveQuestionSchema = z.object({
  direction: z.enum(['up', 'down']),
}) satisfies z.ZodType<MoveQuestionRequest, unknown>;

// ── Attempts ───────────────────────────────────────────────────────────

const questionIdSchema = z.string().min(1).max(64);

const fewEnough = (value: Record<string, unknown>) =>
  Object.keys(value).length <= QUIZ_MAX_QUESTIONS;

/**
 * PUT .../attempts/:attemptId/answers and POST .../submit. Null clears an answer. Whether each
 * answer fits its question (an option of that question, true/false, text) is checked by the API.
 */
export const saveAnswersSchema = z.object({
  answers: z
    .record(
      questionIdSchema,
      z
        .union([
          z
            .string()
            .max(
              STUDENT_ANSWER_MAX_LENGTH,
              `Answers can be at most ${STUDENT_ANSWER_MAX_LENGTH} characters`,
            ),
          z.boolean(),
        ])
        .nullable(),
    )
    .refine(fewEnough, 'Too many answers'),
}) satisfies z.ZodType<SaveAnswersRequest, unknown>;

/** PUT .../attempts/:attemptId/marks — the question's own marks are the upper limit (API). */
export const adjustMarksSchema = z.object({
  marks: z
    .record(
      questionIdSchema,
      z
        .number({ message: 'Enter marks' })
        .min(0, 'Marks cannot be negative')
        .refine(hasAtMostTwoDecimals, TWO_DECIMALS),
    )
    .refine((value) => Object.keys(value).length > 0, 'Enter marks')
    .refine(fewEnough, 'Too many questions'),
}) satisfies z.ZodType<AdjustMarksRequest, unknown>;

// ── Web forms (text inputs; converted before sending) ─────────────────

const wholeNumberText = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .refine(
      (v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max),
      `${label} must be a whole number from ${min} to ${max}`,
    );

/** The quiz details form. Times are datetime-local values ('' for none). */
export const quizFormSchema = z.object({
  title: quizTitleSchema,
  description: quizDescriptionSchema,
  /** '' means no time limit. */
  timeLimitMinutes: wholeNumberText(1, QUIZ_MAX_TIME_LIMIT_MINUTES, 'The time limit'),
  maxAttempts: wholeNumberText(1, QUIZ_MAX_ATTEMPTS, 'Attempts').refine(
    (v) => v !== '',
    'Enter the number of attempts',
  ),
  opensAt: z.string(),
  closesAt: z.string(),
});

/** Marks typed as text (question editor and the teacher's mark changes). */
export const marksTextSchema = z
  .string()
  .trim()
  .min(1, 'Enter the marks')
  .refine((v) => Number.isFinite(Number(v)) && Number(v) >= 0, 'Enter a number')
  .refine((v) => hasAtMostTwoDecimals(Number(v)), TWO_DECIMALS);
