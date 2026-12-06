import { z } from 'zod';
import { parseTrustProxy, type TrustProxy } from './trust-proxy.js';

/** An optional setting where an empty value (e.g. `GCS_BUCKET=` copied from .env.example) means unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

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
    /**
     * Redis for background jobs (Sprint 10, S10-7): notifications and the 15-minute sweep. If Redis is
     * down the API still serves requests; notifications wait until it is back.
     */
    REDIS_URL: z
      .string()
      .default('redis://localhost:6379')
      .refine((value) => /^rediss?:\/\/[^/\s]+/.test(value), {
        message: 'REDIS_URL must be a redis:// or rediss:// URL',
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
    /**
     * Default requests per minute from one address, for every route without its own limit
     * (sign-in, uploads and exports keep their stricter limits). Raised only for the browser test
     * run, where every test browser shares one address.
     */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(100_000).default(300),
    /**
     * Proxies allowed to tell the API the client's address (X-Forwarded-For), which is used for
     * per-address rate limits and saved with sessions and audit entries. Default `false`: trust
     * nobody. The Next.js /api forwarding passes on whatever the browser sent, so it must never be
     * trusted; set this only for a proxy that writes the header itself (the production load
     * balancer, Sprint 23).
     */
    TRUST_PROXY: z
      .string()
      .default('false')
      .transform((value, ctx): TrustProxy => {
        const parsed = parseTrustProxy(value);
        if (parsed === null) {
          ctx.addIssue({
            code: 'custom',
            message:
              'TRUST_PROXY must be false, a hop count from 1 to 10, or a comma-separated list of addresses, ranges, loopback, linklocal or uniquelocal',
          });
          return z.NEVER;
        }
        return parsed;
      }),
    /**
     * Where uploaded files are kept (S7-1): `local` (a folder on this machine, for development and
     * automated tests) or `gcs` (Google Cloud Storage). Production requires `gcs`.
     */
    STORAGE_DRIVER: z.enum(['local', 'gcs']).default('local'),
    /** Folder for the local driver (relative to the API's working directory). */
    LOCAL_STORAGE_DIR: z.string().min(1).default('.storage'),
    /**
     * Key that signs the local driver's short-lived file links. If unset, a random key is made at
     * startup (links then stop working when the API restarts).
     */
    STORAGE_SIGNING_SECRET: optional(z.string().min(32)),
    /** Private Google Cloud Storage bucket (driver `gcs`). */
    GCS_BUCKET: optional(z.string().min(3)),
    /** Optional: the bucket's project (otherwise taken from the credentials). */
    GCS_PROJECT_ID: optional(z.string().min(1)),
    /**
     * LiveKit (Sprint 13, ADR 0016): the media server for live classes. Without these three, live
     * classes answer "not set up" and the rest of the API works as before.
     * LIVEKIT_URL is the server's address as the API reaches it (http/https).
     */
    LIVEKIT_URL: optional(z.url({ protocol: /^https?$/ })),
    /** The address browsers connect to (ws/wss). Defaults to LIVEKIT_URL with ws/wss. */
    LIVEKIT_PUBLIC_URL: optional(z.url({ protocol: /^wss?$/ })),
    LIVEKIT_API_KEY: optional(z.string().min(3)),
    /** Signs room passes and webhooks. Server-side only: never sent to the browser. */
    LIVEKIT_API_SECRET: optional(z.string().min(32)),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.AUTH_TEST_MODE) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_TEST_MODE'],
        message: 'AUTH_TEST_MODE must not be enabled in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER !== 'gcs') {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_DRIVER'],
        message: 'STORAGE_DRIVER must be gcs in production',
      });
    }
    if (env.STORAGE_DRIVER === 'gcs' && !env.GCS_BUCKET) {
      ctx.addIssue({
        code: 'custom',
        path: ['GCS_BUCKET'],
        message: 'GCS_BUCKET is required when STORAGE_DRIVER is gcs',
      });
    }
    const livekit = [env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET];
    if (livekit.some(Boolean) && !livekit.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['LIVEKIT_URL'],
        message: 'Set all of LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET, or none of them',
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
