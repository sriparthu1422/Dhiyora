import type {
  RemoveRoleRequest,
  SuspendUserRequest,
  UpdateSchoolSettingsRequest,
} from '@dhiyora/types';
import { z } from 'zod';
import { calendarDateSchema, parseCalendarDate } from './attendance.js';
import { schoolNameSchema } from './classes.js';

/** Admin dashboard (Sprint 11, ADR 0013). */

export const ADMIN_PAGE_SIZE = 25;
export const SUSPEND_REASON_MAX_LENGTH = 500;
export const AUDIT_PAGE_SIZE = 25;
export const AUDIT_MAX_PAGE_SIZE = 100;

const ROLES = ['ADMIN', 'TEACHER', 'STUDENT'] as const;

const searchSchema = z.string().trim().max(100).optional();
const pageSchema = z.coerce.number().int().min(1).max(10_000).default(1);

/** `?q&role&status&page` for the users lists. */
export const adminUsersQuerySchema = z.object({
  q: searchSchema,
  role: z.enum(ROLES).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  page: pageSchema,
});

/** `?q&page` for the students list. */
export const adminStudentsQuerySchema = z.object({ q: searchSchema, page: pageSchema });

export const suspendUserSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Give a reason (at least 3 characters)')
    .max(SUSPEND_REASON_MAX_LENGTH, `Use at most ${SUSPEND_REASON_MAX_LENGTH} characters`),
}) satisfies z.ZodType<SuspendUserRequest, unknown>;

export const removeRoleSchema = z.object({
  role: z.enum(ROLES),
}) satisfies z.ZodType<RemoveRoleRequest, unknown>;

// ── Time zones (S11-5) ─────────────────────────────────────────────────

/**
 * Whether the time zone is an IANA name the runtime knows, e.g. `Asia/Kolkata` or `UTC`. Stored
 * as written: runtimes disagree on preferred spellings (Node reports `Asia/Calcutta`).
 */
export function isValidTimezone(value: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-/]{0,63}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timezoneSchema = z
  .string()
  .trim()
  .refine((value) => isValidTimezone(value), 'Choose a time zone from the list');

// ── School settings (S11-5) ────────────────────────────────────────────

export const updateSchoolSettingsSchema = z
  .object({
    name: schoolNameSchema.optional(),
    timezone: timezoneSchema.optional(),
    defaultJoinRequiresApproval: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    message: 'Change at least one setting',
  }) satisfies z.ZodType<UpdateSchoolSettingsRequest, unknown>;

/** The settings form: every field present. */
export const schoolSettingsFormSchema = z.object({
  name: schoolNameSchema,
  timezone: timezoneSchema,
  defaultJoinRequiresApproval: z.boolean(),
});

// ── Audit log (S11-6) ──────────────────────────────────────────────────

/** Filter groups offered on the audit log page: the action starts with the prefix. */
export const AUDIT_ACTION_GROUPS = [
  { prefix: 'user.', label: 'Account suspension' },
  { prefix: 'role.', label: 'Roles' },
  { prefix: 'school.', label: 'Schools and settings' },
  { prefix: 'invitation.', label: 'Invitations' },
  { prefix: 'access_request.', label: 'Access requests' },
  { prefix: 'class.', label: 'Classes' },
  { prefix: 'enrollment.', label: 'Enrollments' },
  { prefix: 'material.', label: 'Study materials' },
  { prefix: 'assignment.', label: 'Assignments' },
  { prefix: 'submission.', label: 'Submissions and grading' },
  { prefix: 'quiz.', label: 'Quizzes' },
  { prefix: 'attendance.', label: 'Attendance' },
  { prefix: 'results.', label: 'Results' },
] as const;

export const auditLogQuerySchema = z
  .object({
    schoolId: z.string().min(1).max(64).optional(),
    /** Action or the start of one, e.g. `user.` or `user.suspend`. */
    action: z
      .string()
      .trim()
      .max(64)
      .regex(/^[a-z_.]+$/, 'Unknown action')
      .optional(),
    /** Part of the actor's name or email. */
    actor: searchSchema,
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
    before: z.string().min(1).max(64).optional(),
    limit: z.coerce.number().int().min(1).max(AUDIT_MAX_PAGE_SIZE).default(AUDIT_PAGE_SIZE),
  })
  .refine((q) => !q.from || !q.to || parseCalendarDate(q.from)! <= parseCalendarDate(q.to)!, {
    message: 'The start date must be on or before the end date',
    path: ['to'],
  });
