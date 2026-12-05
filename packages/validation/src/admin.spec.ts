import { describe, expect, it } from 'vitest';
import {
  auditLogQuerySchema,
  isValidTimezone,
  suspendUserSchema,
  updateSchoolSettingsSchema,
} from './admin.js';

describe('admin validation (Sprint 11)', () => {
  it('accepts real IANA time zones and rejects others', () => {
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('UTC')).toBe(true);
    expect(isValidTimezone('America/Argentina/Buenos_Aires')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
    expect(isValidTimezone('Asia/Kolkata; DROP TABLE')).toBe(false);
  });

  it('school settings: at least at least one known field', () => {
    expect(updateSchoolSettingsSchema.parse({ timezone: ' Europe/London ' })).toEqual({
      timezone: 'Europe/London',
    });
    expect(updateSchoolSettingsSchema.safeParse({}).success).toBe(false);
    expect(updateSchoolSettingsSchema.safeParse({ code: 'new-code' }).success).toBe(false);
    expect(updateSchoolSettingsSchema.safeParse({ status: 'INACTIVE' }).success).toBe(false);
    expect(updateSchoolSettingsSchema.safeParse({ timezone: 'Nowhere/City' }).success).toBe(false);
    expect(updateSchoolSettingsSchema.safeParse({ name: 'X' }).success).toBe(false);
  });

  it('suspension needs a reason', () => {
    expect(suspendUserSchema.safeParse({ reason: '  ' }).success).toBe(false);
    expect(suspendUserSchema.parse({ reason: '  Shared their account  ' })).toEqual({
      reason: 'Shared their account',
    });
    expect(suspendUserSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
  });

  it('audit log filters', () => {
    expect(auditLogQuerySchema.parse({})).toMatchObject({ limit: 25 });
    expect(auditLogQuerySchema.parse({ action: 'user.', limit: '10' })).toMatchObject({
      action: 'user.',
      limit: 10,
    });
    expect(auditLogQuerySchema.safeParse({ action: "user.'; --" }).success).toBe(false);
    expect(auditLogQuerySchema.safeParse({ from: '2026-12-05', to: '2026-12-01' }).success).toBe(
      false,
    );
    expect(auditLogQuerySchema.safeParse({ limit: 500 }).success).toBe(false);
  });
});
