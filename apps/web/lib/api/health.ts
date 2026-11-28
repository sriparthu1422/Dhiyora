import type { HealthResponse } from '@dhiyora/types';
import { healthResponseSchema } from '@dhiyora/validation';

/**
 * Fetches GET /api/health through the same-origin proxy.
 * A 503 still carries a valid body (status "degraded"), so the body is parsed for any status.
 * Throws when the API cannot be reached or returns an unexpected body.
 */
export async function fetchHealth(fetchImpl: typeof fetch = fetch): Promise<HealthResponse> {
  const response = await fetchImpl('/api/health', { cache: 'no-store' });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(`API unreachable (HTTP ${response.status})`);
  }
  const parsed = healthResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new Error('Unexpected health response from API');
  }
  return parsed.data;
}
