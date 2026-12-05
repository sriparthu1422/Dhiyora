import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import { shouldRetry } from './retry';

describe('shouldRetry', () => {
  it('does not retry client errors such as 404 or 403', () => {
    expect(shouldRetry(0, new ApiError(404, 'Class not found'))).toBe(false);
    expect(shouldRetry(0, new ApiError(403, 'Forbidden'))).toBe(false);
    expect(shouldRetry(0, new ApiError(400, 'Bad request'))).toBe(false);
  });

  it('retries network errors, 5xx, 408 and 429 up to twice', () => {
    expect(shouldRetry(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetry(1, new ApiError(503, 'Unavailable'))).toBe(true);
    expect(shouldRetry(0, new ApiError(429, 'Too many requests'))).toBe(true);
    expect(shouldRetry(0, new ApiError(408, 'Timeout'))).toBe(true);
    expect(shouldRetry(2, new ApiError(503, 'Unavailable'))).toBe(false);
  });
});
