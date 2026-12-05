import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './health.js';

describe('healthResponseSchema', () => {
  const valid = {
    status: 'ok',
    service: 'dhiyora-api',
    checks: { database: 'up', redis: 'up' },
    timestamp: '2026-11-28T10:00:00.000Z',
  };

  it('accepts a valid health response', () => {
    expect(healthResponseSchema.parse(valid)).toEqual(valid);
  });

  it('requires the Redis check', () => {
    expect(healthResponseSchema.safeParse({ ...valid, checks: { database: 'up' } }).success).toBe(
      false,
    );
  });

  it('rejects an unknown status', () => {
    expect(healthResponseSchema.safeParse({ ...valid, status: 'broken' }).success).toBe(false);
  });

  it('rejects a response from a different service', () => {
    expect(healthResponseSchema.safeParse({ ...valid, service: 'other' }).success).toBe(false);
  });

  it('rejects a non-ISO timestamp', () => {
    expect(healthResponseSchema.safeParse({ ...valid, timestamp: 'yesterday' }).success).toBe(
      false,
    );
  });
});
