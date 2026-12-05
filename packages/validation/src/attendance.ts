import type { AttendanceStatus, AttendanceTotals, SaveAttendanceRequest } from '@dhiyora/types';
import { z } from 'zod';

export const ATTENDANCE_STATUSES = [
  'PRESENT',
  'ABSENT',
  'LATE',
  'EXCUSED',
] as const satisfies readonly AttendanceStatus[];
export const ATTENDANCE_NOTE_MAX_LENGTH = 200;
/** Longest period for a summary or export (S10-5): one year, leap day included. */
export const ATTENDANCE_MAX_RANGE_DAYS = 366;
/** A class's roster is at most this many students per save. */
export const ATTENDANCE_MAX_RECORDS = 500;

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` as a UTC midnight timestamp, or null when it is not a real calendar date. */
export function parseCalendarDate(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null;
  if (date.getUTCDate() !== day || year < 2000 || year > 2999) return null;
  return time;
}

/** Calendar days from `from` to `to` inclusive (both `YYYY-MM-DD`). */
export function daysInRange(from: string, to: string): number {
  return Math.round((parseCalendarDate(to)! - parseCalendarDate(from)!) / DAY_MS) + 1;
}

/** `YYYY-MM-DD` moved by `days` (may be negative). */
export function addDays(date: string, days: number): string {
  return new Date(parseCalendarDate(date)! + days * DAY_MS).toISOString().slice(0, 10);
}

/** Today's date in an IANA time zone (S10-3), e.g. `Asia/Kolkata`. */
export function todayIn(timezone: string, now: Date = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** S10-4: present and late count as attended; excused days are left out of the rate. */
export function summariseAttendance(statuses: Iterable<AttendanceStatus>): AttendanceTotals {
  const totals = { present: 0, absent: 0, late: 0, excused: 0 };
  for (const status of statuses) {
    if (status === 'PRESENT') totals.present += 1;
    else if (status === 'ABSENT') totals.absent += 1;
    else if (status === 'LATE') totals.late += 1;
    else totals.excused += 1;
  }
  const attended = totals.present + totals.late;
  const counted = attended + totals.absent;
  return {
    ...totals,
    attended,
    counted,
    rate: counted === 0 ? null : Math.round((attended / counted) * 100),
  };
}

export const calendarDateSchema = z
  .string()
  .refine((value) => parseCalendarDate(value) !== null, 'Use a real date (YYYY-MM-DD)');

export const attendanceStatusSchema = z.enum(ATTENDANCE_STATUSES);

export const attendanceNoteSchema = z
  .string()
  .trim()
  .max(ATTENDANCE_NOTE_MAX_LENGTH, `Use at most ${ATTENDANCE_NOTE_MAX_LENGTH} characters`)
  .nullish()
  .transform((value) => (value ? value : null));

export const saveAttendanceSchema = z
  .object({
    records: z
      .array(
        z.object({
          studentId: z.string().min(1).max(64),
          status: attendanceStatusSchema,
          note: attendanceNoteSchema,
        }),
      )
      .min(1, 'Mark at least one student')
      .max(ATTENDANCE_MAX_RECORDS),
  })
  .refine((body) => new Set(body.records.map((r) => r.studentId)).size === body.records.length, {
    message: 'Each student can be marked only once',
    path: ['records'],
  }) satisfies z.ZodType<SaveAttendanceRequest, unknown>;

/** `?from&to` for summaries and exports: a period of up to one year. */
export const attendanceRangeSchema = z
  .object({ from: calendarDateSchema, to: calendarDateSchema })
  .refine((r) => parseCalendarDate(r.from)! <= parseCalendarDate(r.to)!, {
    message: 'The start date must be on or before the end date',
    path: ['to'],
  })
  .refine((r) => daysInRange(r.from, r.to) <= ATTENDANCE_MAX_RANGE_DAYS, {
    message: `Choose a period of at most ${ATTENDANCE_MAX_RANGE_DAYS} days`,
    path: ['to'],
  });
