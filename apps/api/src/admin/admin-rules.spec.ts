import type { AuthUserRole } from '@dhiyora/types';
import { describe, expect, it } from 'vitest';
import {
  accountDecision,
  meanPercent,
  percent,
  periodIn,
  reportFileName,
  schoolsAdministered,
  startOfDayIn,
  totalsOf,
} from './admin-rules.js';
import { summariseAttendance } from '@dhiyora/validation';

const user = (id: string, roles: AuthUserRole[], status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE') => ({
  id,
  roles,
  status,
});
const platform = user('p', [{ role: 'ADMIN', schoolId: null }]);
const adminA = user('a', [{ role: 'ADMIN', schoolId: 'A' }]);

describe('admin rules (Sprint 11)', () => {
  it('S11-1: the platform admin administers every school, a school admin only theirs', () => {
    expect(schoolsAdministered(platform, 'user.manage')).toBe('all');
    expect(schoolsAdministered(adminA, 'user.manage')).toEqual(['A']);
    expect(
      schoolsAdministered(user('t', [{ role: 'TEACHER', schoolId: 'A' }]), 'user.manage'),
    ).toEqual([]);
    expect(
      schoolsAdministered(
        user('x', [{ role: 'ADMIN', schoolId: 'A' }], 'SUSPENDED'),
        'user.manage',
      ),
    ).toEqual([]);
  });

  it('S11-2: who may suspend whom', () => {
    const teacherA = { id: 't', roles: [{ role: 'TEACHER' as const, schoolId: 'A' }] };
    const teacherAB = {
      id: 't2',
      roles: [
        { role: 'TEACHER' as const, schoolId: 'A' },
        { role: 'STUDENT' as const, schoolId: 'B' },
      ],
    };
    expect(accountDecision(adminA, teacherA)).toEqual({ allowed: true });
    expect(accountDecision(adminA, teacherAB)).toEqual({ allowed: false, reason: 'other-school' });
    expect(accountDecision(platform, teacherAB)).toEqual({ allowed: true });
    expect(accountDecision(adminA, { id: 'a', roles: adminA.roles })).toEqual({
      allowed: false,
      reason: 'self',
    });
    expect(accountDecision(adminA, { id: 'p', roles: platform.roles })).toEqual({
      allowed: false,
      reason: 'platform-admin',
    });
    expect(accountDecision(platform, { id: 'p2', roles: platform.roles })).toEqual({
      allowed: false,
      reason: 'platform-admin',
    });
    // Someone with no role anywhere is not in a school admin's schools.
    expect(accountDecision(adminA, { id: 'n', roles: [] })).toEqual({
      allowed: false,
      reason: 'other-school',
    });
  });

  it('days start at local midnight in the school time zone', () => {
    expect(startOfDayIn('2026-12-05', 'Asia/Kolkata').toISOString()).toBe(
      '2026-12-04T18:30:00.000Z',
    );
    expect(startOfDayIn('2026-12-05', 'UTC').toISOString()).toBe('2026-12-05T00:00:00.000Z');
    // New York changes clocks on 2026-03-08 (UTC-5 before, UTC-4 after).
    expect(startOfDayIn('2026-03-08', 'America/New_York').toISOString()).toBe(
      '2026-03-08T05:00:00.000Z',
    );
    expect(startOfDayIn('2026-03-09', 'America/New_York').toISOString()).toBe(
      '2026-03-09T04:00:00.000Z',
    );
    const period = periodIn('2026-12-01', '2026-12-05', 'Asia/Kolkata');
    expect(period.gte.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(period.lt.toISOString()).toBe('2026-12-05T18:30:00.000Z');
  });

  it('attendance totals from counts match the per-record rule (S10-4)', () => {
    const statuses = ['PRESENT', 'PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] as const;
    expect(totalsOf({ PRESENT: 2, LATE: 1, ABSENT: 1, EXCUSED: 1 })).toEqual(
      summariseAttendance(statuses),
    );
    expect(totalsOf({ EXCUSED: 3 }).rate).toBeNull();
  });

  it('percentages and file names', () => {
    expect(percent(7, 10)).toBe(70);
    expect(percent(0, 0)).toBeNull();
    expect(meanPercent([50, null, 100])).toBe(75);
    expect(meanPercent([null])).toBeNull();
    expect(reportFileName('results', 'Greenfield High!', '2026-01-01', '2026-12-31')).toBe(
      'results-greenfield-high-2026-01-01-to-2026-12-31.csv',
    );
    expect(reportFileName('results', '¡¡')).toBe('results-school.csv');
  });
});
