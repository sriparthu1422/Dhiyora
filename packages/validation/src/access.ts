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

/** Display name rules, shared by the profile form and PATCH /api/me/profile. */
export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(200, 'Use at most 200 characters');

/** PATCH /api/me/profile */
export const updateProfileSchema = z
  .object({
    name: displayNameSchema.optional(),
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

/** The profile page form: display name plus one title/bio block per teacher profile. */
export const profileFormSchema = z.object({
  name: displayNameSchema,
  teacherProfiles: z.array(
    z.object({
      schoolId: z.string().min(1),
      schoolName: z.string(),
      title: z.string().trim().max(100, 'Use at most 100 characters'),
      bio: z.string().trim().max(1000, 'Use at most 1000 characters'),
    }),
  ),
});
