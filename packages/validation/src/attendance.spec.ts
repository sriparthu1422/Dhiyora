import { describe, expect, it } from 'vitest';
import {
  addDays,
  attendanceRangeSchema,
  daysInRange,
  parseCalendarDate,
  saveAttendanceSchema,
  summariseAttendance,
  todayIn,
} from './attendance.js';

describe('calendar dates', () => {
  it('accepts real dates only', () => {
    expect(parseCalendarDate('2026-12-05')).toBe(Date.UTC(2026, 11, 5));
    expect(parseCalendarDate('2028-02-29')).not.toBeNull();
    expect(parseCalendarDate('2027-02-29')).toBeNull();
    expect(parseCalendarDate('2026-13-01')).toBeNull();
    expect(parseCalendarDate('2026-1-5')).toBeNull();
    expect(parseCalendarDate('05/12/2026')).toBeNull();
  });

  it('counts and moves days across months', () => {
    expect(daysInRange('2026-12-01', '2026-12-01')).toBe(1);
    expect(daysInRange('2026-11-30', '2026-12-02')).toBe(3);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('S10-3: today depends on the school time zone', () => {
    // 20:00 UTC on 5 Dec is already 6 Dec in India (UTC+5:30) but still 5 Dec in New York.
    const now = new Date('2026-12-05T20:00:00Z');
    expect(todayIn('Asia/Kolkata', now)).toBe('2026-12-06');
    expect(todayIn('America/New_York', now)).toBe('2026-12-05');
  });
});

describe('S10-4: attendance rate', () => {
  it('counts present and late as attended and leaves excused out', () => {
    expect(summariseAttendance(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'])).toEqual({
      present: 1,
      absent: 1,
      late: 1,
      excused: 1,
      attended: 2,
      counted: 3,
      rate: 67,
    });
  });

  it('has no rate when nothing counts', () => {
    expect(summariseAttendance([]).rate).toBeNull();
    expect(summariseAttendance(['EXCUSED']).rate).toBeNull();
  });
});

describe('saveAttendanceSchema', () => {
  it('trims notes and turns empty notes into null', () => {
    const parsed = saveAttendanceSchema.parse({
      records: [
        { studentId: 's1', status: 'ABSENT', note: '  Doctor  ' },
        { studentId: 's2', status: 'PRESENT', note: '   ' },
        { studentId: 's3', status: 'LATE' },
      ],
    });
    expect(parsed.records.map((r) => r.note)).toEqual(['Doctor', null, null]);
  });

  it('rejects unknown statuses, duplicates and empty saves', () => {
    expect(
      saveAttendanceSchema.safeParse({ records: [{ studentId: 's1', status: 'AWAY' }] }).success,
    ).toBe(false);
    expect(
      saveAttendanceSchema.safeParse({
        records: [
          { studentId: 's1', status: 'PRESENT' },
          { studentId: 's1', status: 'ABSENT' },
        ],
      }).success,
    ).toBe(false);
    expect(saveAttendanceSchema.safeParse({ records: [] }).success).toBe(false);
  });
});

describe('attendanceRangeSchema', () => {
  it('accepts up to one year and rejects reversed or longer periods', () => {
    expect(attendanceRangeSchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success).toBe(
      true,
    );
    expect(attendanceRangeSchema.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success).toBe(
      false,
    );
    expect(attendanceRangeSchema.safeParse({ from: '2025-01-01', to: '2026-12-31' }).success).toBe(
      false,
    );
  });
});
