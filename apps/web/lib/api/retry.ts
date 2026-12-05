import { ApiError } from './client';

/**
 * Retry policy for queries: a 4xx answer (not found, no permission, invalid request) will not
 * change on retry, so it is shown at once; network errors and 5xx answers are retried up to
 * twice. 408 (timeout) and 429 (rate limited) are worth retrying.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  if (error instanceof ApiError) {
    const { status } = error;
    if (status >= 400 && status < 500) return status === 408 || status === 429;
  }
  return true;
}
