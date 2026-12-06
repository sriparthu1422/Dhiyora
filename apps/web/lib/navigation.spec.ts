import { describe, expect, it } from 'vitest';
import { DASHBOARDS, dashboardPath, dashboardsFor } from './navigation';

describe('dashboard navigation', () => {
  it('lists the dashboards a user may open, administrator first', () => {
    expect(dashboardsFor([])).toEqual([]);
    expect(dashboardsFor([{ role: 'STUDENT' }])).toEqual(['student']);
    expect(dashboardsFor([{ role: 'TEACHER' }, { role: 'ADMIN' }])).toEqual(['admin', 'teacher']);
  });

  it('builds dashboard paths', () => {
    expect(dashboardPath('teacher')).toBe('/teacher');
    expect(dashboardPath('admin', 'audit-logs')).toBe('/admin/audit-logs');
  });

  it('contains every Phase 1.5 dashboard feature with unique slugs', () => {
    expect(DASHBOARDS.teacher.sections.map((s) => s.title)).toEqual([
      'Overview',
      'My classes',
      'Students',
      'Assignments',
      'Quizzes',
      'Attendance',
      'Study materials',
      'Results',
      'Live class schedule',
    ]);
    expect(DASHBOARDS.student.sections).toHaveLength(10);
    expect(DASHBOARDS.admin.sections).toHaveLength(9);
    for (const dashboard of Object.values(DASHBOARDS)) {
      const slugs = dashboard.sections.map((s) => s.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  it('opens the built sections (Sprint 6 classes, students, subjects, schools, teachers; Sprint 7 materials; Sprint 8 assignments; Sprint 9 quizzes and results; Sprint 10 attendance; Sprint 13 live classes)', () => {
    const available = (role: keyof typeof DASHBOARDS) =>
      DASHBOARDS[role].sections.filter((s) => s.slug && !s.availableIn).map((s) => s.slug);
    expect(available('teacher')).toEqual([
      'classes',
      'students',
      'assignments',
      'quizzes',
      'attendance',
      'materials',
      'results',
      'live-classes',
    ]);
    expect(available('student')).toEqual([
      'classes',
      'subjects',
      'materials',
      'assignments',
      'quizzes',
      'results',
      'attendance',
      'live-classes',
    ]);
    expect(available('admin')).toEqual([
      'users',
      'teachers',
      'students',
      'schools',
      'classes',
      'reports',
      'settings',
      'audit-logs',
    ]);
  });
});
