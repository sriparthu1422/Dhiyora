import type {
  AuthUser,
  CsrfResponse,
  GoogleLoginRequest,
  MeResponse,
  TestLoginRequest,
} from '@dhiyora/types';
import { z } from 'zod';

/** Request body for POST /api/auth/google. */
export const googleLoginRequestSchema = z.object({
  credential: z.string().min(1, 'credential is required').max(8192),
}) satisfies z.ZodType<GoogleLoginRequest>;

/** Request body for POST /api/auth/test-login (automated tests only). */
export const testLoginRequestSchema = z.object({
  email: z.email(),
  name: z.string().trim().min(1).max(200),
  subject: z.string().min(1).max(255).optional(),
}) satisfies z.ZodType<TestLoginRequest>;

export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  roles: z.array(
    z.object({
      role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']),
      schoolId: z.string().nullable(),
    }),
  ),
}) satisfies z.ZodType<AuthUser>;

export const meResponseSchema = z.object({ user: authUserSchema }) satisfies z.ZodType<MeResponse>;

export const csrfResponseSchema = z.object({
  csrfToken: z.string().min(1),
}) satisfies z.ZodType<CsrfResponse>;
