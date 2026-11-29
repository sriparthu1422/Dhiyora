import { describe, expect, it } from 'vitest';
import { googleLoginRequestSchema, meResponseSchema, testLoginRequestSchema } from './auth.js';

describe('auth schemas', () => {
  it('requires a non-empty Google credential', () => {
    expect(googleLoginRequestSchema.safeParse({ credential: 'eyJ...' }).success).toBe(true);
    expect(googleLoginRequestSchema.safeParse({ credential: '' }).success).toBe(false);
    expect(googleLoginRequestSchema.safeParse({}).success).toBe(false);
  });

  it('rejects an oversized credential', () => {
    expect(googleLoginRequestSchema.safeParse({ credential: 'x'.repeat(9000) }).success).toBe(
      false,
    );
  });

  it('validates test-login input', () => {
    expect(testLoginRequestSchema.safeParse({ email: 'a@b.test', name: 'A' }).success).toBe(true);
    expect(testLoginRequestSchema.safeParse({ email: 'not-an-email', name: 'A' }).success).toBe(
      false,
    );
    expect(testLoginRequestSchema.safeParse({ email: 'a@b.test', name: '  ' }).success).toBe(false);
  });

  it('parses a /me response', () => {
    const body = {
      user: {
        id: 'u1',
        email: 'a@b.test',
        name: 'A',
        avatarUrl: null,
        status: 'ACTIVE',
        roles: [{ role: 'ADMIN', schoolId: null }],
      },
    };
    expect(meResponseSchema.parse(body)).toEqual(body);
  });
});
