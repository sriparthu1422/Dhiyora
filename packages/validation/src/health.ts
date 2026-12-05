import type { HealthResponse } from '@dhiyora/types';
import { z } from 'zod';

/** Runtime schema for the `GET /api/health` response contract. */
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.literal('dhiyora-api'),
  checks: z.object({
    database: z.enum(['up', 'down']),
    redis: z.enum(['up', 'down']),
  }),
  timestamp: z.iso.datetime(),
}) satisfies z.ZodType<HealthResponse>;
