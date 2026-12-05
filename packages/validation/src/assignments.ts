import type {
  CreateAssignmentRequest,
  GradeSubmissionRequest,
  SubmitAssignmentFields,
  UpdateAssignmentRequest,
} from '@dhiyora/types';
import { z } from 'zod';
import {
  fileExtension,
  formatFileSize,
  MATERIAL_FILE_TYPES,
  type MaterialFileType,
} from './materials.js';

/** Most files on one assignment, and on one submission (S8-4). */
export const ASSIGNMENT_MAX_FILES = 5;

/** Highest maximum marks an assignment may have. */
export const ASSIGNMENT_MAX_MARKS_LIMIT = 1000;

/**
 * Files allowed on assignments and submissions (S8-4): the study-material document and image types
 * (25 MB each), without video. The API also checks each file's content signature.
 */
export const ASSIGNMENT_FILE_TYPES: readonly MaterialFileType[] = MATERIAL_FILE_TYPES.filter(
  (t) => t.kind !== 'video',
);

/** For error messages and the file picker's hint. */
export const ASSIGNMENT_FILE_TYPES_TEXT = 'PDF, PNG, JPEG, WEBP, GIF, DOCX, PPTX or XLSX';

/** Largest single file on an assignment or submission. */
export const ASSIGNMENT_MAX_FILE_BYTES = Math.max(...ASSIGNMENT_FILE_TYPES.map((t) => t.maxBytes));

/** For the file picker's `accept` attribute. */
export const ASSIGNMENT_ACCEPT = ASSIGNMENT_FILE_TYPES.flatMap((t) =>
  t.extensions.map((e) => `.${e}`),
).join(',');

export function assignmentTypeForName(fileName: string): MaterialFileType | undefined {
  const ext = fileExtension(fileName);
  return ASSIGNMENT_FILE_TYPES.find((t) => t.extensions.includes(ext));
}

/**
 * Checks a chosen file before uploading (the API applies the same rules and also checks the
 * content). Returns an error message, or null when the file may be uploaded.
 */
export function checkAssignmentFile(file: { name: string; size: number }): string | null {
  const type = assignmentTypeForName(file.name);
  if (!type) {
    return `This type of file cannot be uploaded. Use ${ASSIGNMENT_FILE_TYPES_TEXT}.`;
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > type.maxBytes) {
    return `This file is too large. The limit is ${formatFileSize(type.maxBytes)}.`;
  }
  return null;
}

/** Marks are stored with 2 decimal places (Decimal(7, 2)). */
export function hasAtMostTwoDecimals(value: number): boolean {
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

const TWO_DECIMALS = 'Use at most 2 decimal places';

export const assignmentTitleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title')
  .max(200, 'Use at most 200 characters');

export const assignmentInstructionsSchema = z
  .string()
  .trim()
  .max(10_000, 'Use at most 10,000 characters');

export const maxMarksSchema = z
  .number({ message: 'Enter the maximum marks' })
  .min(1, 'Use at least 1')
  .max(ASSIGNMENT_MAX_MARKS_LIMIT, `Use at most ${ASSIGNMENT_MAX_MARKS_LIMIT}`)
  .refine(hasAtMostTwoDecimals, TWO_DECIMALS);

const dueAtSchema = z.iso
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

/** POST /api/classes/:classId/assignments */
export const createAssignmentSchema = z.object({
  title: assignmentTitleSchema,
  instructions: assignmentInstructionsSchema.default(''),
  subjectId: optionalId,
  dueAt: dueAtSchema,
  maxMarks: maxMarksSchema,
  acceptLateSubmissions: z.boolean().optional(),
}) satisfies z.ZodType<CreateAssignmentRequest, unknown>;

/** PATCH /api/classes/:classId/assignments/:assignmentId */
export const updateAssignmentSchema = z
  .object({
    title: assignmentTitleSchema.optional(),
    instructions: assignmentInstructionsSchema.optional(),
    subjectId: optionalId,
    dueAt: dueAtSchema,
    maxMarks: maxMarksSchema.optional(),
    acceptLateSubmissions: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'Nothing to update',
  }) satisfies z.ZodType<UpdateAssignmentRequest, unknown>;

const feedbackSchema = z
  .string()
  .trim()
  .max(5000, 'Use at most 5000 characters')
  .nullable()
  .transform((value) => (value === '' ? null : value));

/**
 * PUT .../submissions/:submissionId/grade. The upper limit for marks (the assignment's maximum)
 * is checked by the API.
 */
export const gradeSubmissionSchema = z
  .object({
    marks: z
      .number({ message: 'Enter marks' })
      .min(0, 'Marks cannot be negative')
      .refine(hasAtMostTwoDecimals, TWO_DECIMALS)
      .nullable(),
    feedback: feedbackSchema,
    returnToStudent: z.boolean(),
  })
  .refine((value) => !value.returnToStudent || value.marks !== null, {
    message: 'Enter marks before returning the work',
    path: ['marks'],
  })
  .refine((value) => value.marks !== null || value.feedback !== null, {
    message: 'Enter marks or feedback',
    path: ['marks'],
  }) satisfies z.ZodType<GradeSubmissionRequest, unknown>;

export const textAnswerSchema = z.string().trim().max(20_000, 'Use at most 20,000 characters');

/** Text fields of the multipart hand-in (a single `keepFileIds` arrives as a string). */
export const submitAssignmentFieldsSchema = z.object({
  textAnswer: textAnswerSchema
    .nullable()
    .optional()
    .transform((value) => (value ? value : null)),
  keepFileIds: z
    .union([z.string().max(64), z.array(z.string().max(64)).max(ASSIGNMENT_MAX_FILES)])
    .optional()
    .transform((value) => (value === undefined ? [] : Array.isArray(value) ? value : [value])),
}) satisfies z.ZodType<SubmitAssignmentFields, unknown>;

// ── Web forms (text inputs; converted before sending) ─────────────────

/** The create/edit dialog. `dueAt` is a datetime-local value ('' for no due date). */
export const assignmentFormSchema = z.object({
  title: assignmentTitleSchema,
  instructions: assignmentInstructionsSchema,
  maxMarks: z
    .string()
    .trim()
    .min(1, 'Enter the maximum marks')
    .refine((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 1 && n <= ASSIGNMENT_MAX_MARKS_LIMIT;
    }, `Enter a number from 1 to ${ASSIGNMENT_MAX_MARKS_LIMIT}`)
    .refine((v) => hasAtMostTwoDecimals(Number(v)), TWO_DECIMALS),
  dueAt: z.string(),
});

/** The grading panel. Marks are checked against the assignment's maximum in the component. */
export const gradeFormSchema = z.object({
  marks: z
    .string()
    .trim()
    .refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0), 'Enter a number')
    .refine((v) => v === '' || hasAtMostTwoDecimals(Number(v)), TWO_DECIMALS),
  feedback: z.string().max(5000, 'Use at most 5000 characters'),
});
