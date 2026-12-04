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

  it('opens the Sprint 6 sections (classes, students, subjects, schools, teachers)', () => {
    const available = (role: keyof typeof DASHBOARDS) =>
      DASHBOARDS[role].sections.filter((s) => s.slug && !s.availableIn).map((s) => s.slug);
    expect(available('teacher')).toEqual(['classes', 'students']);
    expect(available('student')).toEqual(['classes', 'subjects']);
    expect(available('admin')).toEqual(['teachers', 'schools', 'classes']);
  });
});
