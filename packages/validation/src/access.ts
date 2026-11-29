import type {
  CreateAccessRequestRequest,
  CreateInvitationRequest,
  UpdateProfileRequest,
} from '@dhiyora/types';
import { z } from 'zod';

/** POST /api/schools/:schoolId/invitations — students are invited through classes (Sprint 6). */
export const createInvitationSchema = z.object({
  email: z.email().transform((value) => value.trim().toLowerCase()),
  role: z.enum(['ADMIN', 'TEACHER']),
}) satisfies z.ZodType<CreateInvitationRequest, unknown>;

/** POST /api/access-requests — a teacher asks a school (identified by its code) for access. */
export const createAccessRequestSchema = z.object({
  schoolCode: z
    .string()
    .trim()
    .min(1, 'Enter your school code')
    .max(64)
    .transform((value) => value.toLowerCase()),
  message: z.string().trim().max(500).optional(),
}) satisfies z.ZodType<CreateAccessRequestRequest, unknown>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value));

/** PATCH /api/me/profile */
export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(200).optional(),
    teacherProfile: z
      .object({
        schoolId: z.string().min(1),
        title: optionalText(100),
        bio: optionalText(1000),
      })
      .optional(),
  })
  .refine((value) => value.name !== undefined || value.teacherProfile !== undefined, {
    message: 'Nothing to update',
  }) satisfies z.ZodType<UpdateProfileRequest, unknown>;
