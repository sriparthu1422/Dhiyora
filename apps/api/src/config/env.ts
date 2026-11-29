import { z } from 'zod';

/**
 * Environment variables required by the API. Validated once at startup;
 * the API refuses to start if any value is missing or invalid.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.url().default('http://localhost:3000'),
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .refine((value) => /^postgres(ql)?:\/\//.test(value), {
        message: 'DATABASE_URL must be a PostgreSQL connection string',
      }),
    /** OAuth 2.0 Web client ID from Google Cloud Console. Not a secret, but never hardcoded. */
    GOOGLE_CLIENT_ID: z
      .string()
      .regex(
        /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/,
        'GOOGLE_CLIENT_ID must be a Google OAuth web client ID (…apps.googleusercontent.com)',
      ),
    /** Absolute session lifetime in hours (default 7 days). */
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    /**
     * Enables POST /api/auth/test-login for automated end-to-end tests.
     * Refused in production (see the check below).
     */
    AUTH_TEST_MODE: z.stringbool().default(false),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.AUTH_TEST_MODE) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_TEST_MODE'],
        message: 'AUTH_TEST_MODE must not be enabled in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
