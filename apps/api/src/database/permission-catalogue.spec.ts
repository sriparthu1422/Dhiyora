import { PERMISSIONS, ROLE_PERMISSIONS } from './permission-catalogue.js';

describe('permission catalogue', () => {
  it('assigns every role only permissions that exist, without duplicates', () => {
    for (const keys of Object.values(ROLE_PERMISSIONS)) {
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(PERMISSIONS).toHaveProperty(key);
    }
  });

  it('uses every permission in at least one role', () => {
    const used = new Set(Object.values(ROLE_PERMISSIONS).flat());
    expect([...used].sort()).toEqual(Object.keys(PERMISSIONS).sort());
  });

  it('keeps teaching permissions away from students (AUTH-04 foundation)', () => {
    const teacherOnly = [
      'class.create',
      'assignment.manage',
      'submission.grade',
      'quiz.manage',
      'attendance.mark',
    ] as const;
    for (const key of teacherOnly) expect(ROLE_PERMISSIONS.STUDENT).not.toContain(key);
  });

  it('keeps administrative permissions away from teachers and students', () => {
    const adminOnly = ['user.suspend', 'audit.view', 'school.manage', 'settings.manage'] as const;
    for (const key of adminOnly) {
      expect(ROLE_PERMISSIONS.TEACHER).not.toContain(key);
      expect(ROLE_PERMISSIONS.STUDENT).not.toContain(key);
    }
  });
});
