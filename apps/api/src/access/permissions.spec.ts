import type { AuthUserRole } from '@dhiyora/types';
import { can, hasSchoolRole, isPlatformAdmin, permissionsOf } from './permissions.js';

const user = (roles: AuthUserRole[], status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE') => ({
  roles,
  status,
});

describe('permissions', () => {
  const teacherA = user([{ role: 'TEACHER', schoolId: 'A' }]);
  const studentA = user([{ role: 'STUDENT', schoolId: 'A' }]);
  const schoolAdminA = user([{ role: 'ADMIN', schoolId: 'A' }]);
  const platformAdmin = user([{ role: 'ADMIN', schoolId: null }]);

  it('grants a teacher teaching permissions in their own school only', () => {
    expect(can(teacherA, 'class.create', 'A')).toBe(true);
    expect(can(teacherA, 'class.create', 'B')).toBe(false);
    expect(can(teacherA, 'class.create')).toBe(true);
  });

  it('AUTH-04: denies teacher-only permissions to students', () => {
    for (const p of [
      'class.create',
      'assignment.manage',
      'submission.grade',
      'quiz.manage',
    ] as const) {
      expect(can(studentA, p, 'A')).toBe(false);
    }
    expect(can(studentA, 'assignment.submit', 'A')).toBe(true);
  });

  it('limits a school admin to their school', () => {
    expect(can(schoolAdminA, 'teacher.manage', 'A')).toBe(true);
    expect(can(schoolAdminA, 'teacher.manage', 'B')).toBe(false);
  });

  it('gives the platform admin ADMIN permissions in every school, but not teaching ones', () => {
    expect(isPlatformAdmin(platformAdmin)).toBe(true);
    expect(can(platformAdmin, 'teacher.manage', 'A')).toBe(true);
    expect(can(platformAdmin, 'teacher.manage', 'Z')).toBe(true);
    expect(can(platformAdmin, 'submission.grade', 'A')).toBe(false);
  });

  it('grants nothing to suspended users', () => {
    expect(can(user([{ role: 'TEACHER', schoolId: 'A' }], 'SUSPENDED'), 'class.view', 'A')).toBe(
      false,
    );
  });

  it('grants nothing to users without roles', () => {
    expect(can(user([]), 'notification.read')).toBe(false);
  });

  it('lists effective permissions without duplicates', () => {
    const perms = permissionsOf([
      { role: 'TEACHER', schoolId: 'A' },
      { role: 'STUDENT', schoolId: 'B' },
    ]);
    expect(perms).toContain('class.create');
    expect(perms).toContain('assignment.submit');
    expect(new Set(perms).size).toBe(perms.length);
  });

  it('checks a school-scoped role', () => {
    expect(hasSchoolRole(teacherA, 'TEACHER', 'A')).toBe(true);
    expect(hasSchoolRole(teacherA, 'TEACHER', 'B')).toBe(false);
  });
});
