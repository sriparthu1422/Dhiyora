import { describe, expect, it } from 'vitest';
import {
  createAccessRequestSchema,
  createInvitationSchema,
  updateProfileSchema,
} from './access.js';

describe('access schemas', () => {
  it('normalises the invited email and allows only ADMIN or TEACHER', () => {
    expect(createInvitationSchema.parse({ email: 'Asha@School.TEST', role: 'TEACHER' })).toEqual({
      email: 'asha@school.test',
      role: 'TEACHER',
    });
    expect(createInvitationSchema.safeParse({ email: 'a@b.test', role: 'STUDENT' }).success).toBe(
      false,
    );
    expect(createInvitationSchema.safeParse({ email: 'nope', role: 'TEACHER' }).success).toBe(
      false,
    );
  });

  it('normalises the school code and requires it', () => {
    expect(createAccessRequestSchema.parse({ schoolCode: '  Green-High ' })).toEqual({
      schoolCode: 'green-high',
    });
    expect(createAccessRequestSchema.safeParse({ schoolCode: '   ' }).success).toBe(false);
  });

  it('accepts a name or a teacher profile update, and rejects an empty update', () => {
    expect(updateProfileSchema.parse({ name: '  Asha  ' })).toEqual({ name: 'Asha' });
    expect(
      updateProfileSchema.parse({ teacherProfile: { schoolId: 's1', title: '', bio: 'Maths' } }),
    ).toEqual({ teacherProfile: { schoolId: 's1', title: null, bio: 'Maths' } });
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateProfileSchema.safeParse({ name: ' ' }).success).toBe(false);
  });
});

describe('profileFormSchema', () => {
  it('trims and validates the profile form', async () => {
    const { profileFormSchema } = await import('./access.js');
    const parsed = profileFormSchema.parse({
      name: '  Asha ',
      teacherProfiles: [{ schoolId: 's1', schoolName: 'School A', title: ' Head ', bio: '' }],
    });
    expect(parsed.name).toBe('Asha');
    expect(parsed.teacherProfiles[0]?.title).toBe('Head');
    expect(profileFormSchema.safeParse({ name: '', teacherProfiles: [] }).success).toBe(false);
  });
});
