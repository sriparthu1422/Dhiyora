import { describe, expect, it } from 'vitest';
import {
  CLASS_CODE_ALPHABET,
  createClassInvitationSchema,
  createClassSchema,
  createSchoolSchema,
  formatClassCode,
  joinClassSchema,
  subjectSchema,
  updateClassSchema,
} from './classes.js';

describe('class code helpers', () => {
  it('uses no look-alike characters', () => {
    for (const ch of ['0', 'O', '1', 'I']) expect(CLASS_CODE_ALPHABET).not.toContain(ch);
    expect(new Set(CLASS_CODE_ALPHABET).size).toBe(CLASS_CODE_ALPHABET.length);
  });

  it('formats a code in two groups of four', () => {
    expect(formatClassCode('ABCDEFGH')).toBe('ABCD-EFGH');
    expect(formatClassCode('SHORT')).toBe('SHORT');
  });
});

describe('joinClassSchema', () => {
  it('ignores case, spaces and hyphens', () => {
    expect(joinClassSchema.parse({ code: ' abcd-efgh ' })).toEqual({ code: 'ABCDEFGH' });
    expect(joinClassSchema.parse({ code: 'AB CD EF GH' })).toEqual({ code: 'ABCDEFGH' });
  });

  it('rejects codes of the wrong length or with other characters', () => {
    expect(joinClassSchema.safeParse({ code: 'ABC' }).success).toBe(false);
    expect(joinClassSchema.safeParse({ code: 'ABCDEFGHJ' }).success).toBe(false);
    expect(joinClassSchema.safeParse({ code: 'ABCD;EFG' }).success).toBe(false);
    expect(joinClassSchema.safeParse({}).success).toBe(false);
  });
});

describe('createSchoolSchema', () => {
  it('trims the name and lower-cases the code', () => {
    expect(
      createSchoolSchema.parse({ name: ' Greenfield High ', code: 'Greenfield-High' }),
    ).toEqual({ name: 'Greenfield High', code: 'greenfield-high' });
  });

  it('rejects codes with spaces, double hyphens or edge hyphens', () => {
    for (const code of ['green field', 'green--high', '-green', 'green-', 'ab', 'a_b_c']) {
      expect(createSchoolSchema.safeParse({ name: 'School', code }).success).toBe(false);
    }
  });
});

describe('class schemas', () => {
  it('creates a class with an optional description (empty becomes null)', () => {
    expect(createClassSchema.parse({ name: ' Maths 10A ', description: '' })).toEqual({
      name: 'Maths 10A',
      description: null,
    });
    expect(createClassSchema.safeParse({ name: '  ' }).success).toBe(false);
  });

  it('updates at least one field and accepts an ISO expiry or null', () => {
    expect(updateClassSchema.safeParse({}).success).toBe(false);
    expect(updateClassSchema.parse({ codeExpiresAt: null })).toEqual({ codeExpiresAt: null });
    expect(updateClassSchema.parse({ codeExpiresAt: '2027-01-31T18:30:00.000Z' })).toEqual({
      codeExpiresAt: '2027-01-31T18:30:00.000Z',
    });
    expect(updateClassSchema.safeParse({ codeExpiresAt: 'next week' }).success).toBe(false);
    expect(updateClassSchema.parse({ joinRequiresApproval: false })).toEqual({
      joinRequiresApproval: false,
    });
  });

  it('validates subject names', () => {
    expect(subjectSchema.parse({ name: ' Algebra ' })).toEqual({ name: 'Algebra' });
    expect(subjectSchema.safeParse({ name: '' }).success).toBe(false);
    expect(subjectSchema.safeParse({ name: 'x'.repeat(81) }).success).toBe(false);
  });

  it('normalises an invited student email', () => {
    expect(createClassInvitationSchema.parse({ email: ' Ravi@School.TEST ' })).toEqual({
      email: 'ravi@school.test',
    });
    expect(createClassInvitationSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });
});
