/**
 * Attendance (Sprint 10, Phase 1.10). Dates are calendar days (`YYYY-MM-DD`) in the school's time
 * zone (S10-3). Contracts for /api/classes/:classId/attendance… and /api/me/attendance.
 */
import type { SubmissionStudent } from './assignments.js';

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

/** Counts over a period; `rate` (0–100, whole number) is null when nothing counts yet (S10-4). */
export interface AttendanceTotals {
  present: number;
  absent: number;
  late: number;
  excused: number;
  /** Present + late. */
  attended: number;
  /** Days that count towards the rate: everything except excused. */
  counted: number;
  rate: number | null;
}

/** One student on the marking sheet for a day. */
export interface AttendanceSheetRow {
  student: SubmissionStudent;
  /** Null when not marked yet that day. */
  status: AttendanceStatus | null;
  note: string | null;
}

/** GET /api/classes/:classId/attendance?date=YYYY-MM-DD — the class's teacher and school admins. */
export interface AttendanceSheetResponse {
  class: { id: string; name: string; archived: boolean };
  date: string;
  /** Today in the school's time zone; later dates cannot be marked (S10-1). */
  today: string;
  timezone: string;
  /** Whether anyone has been marked that day. */
  marked: boolean;
  /** Last change to that day's attendance. */
  updatedAt: string | null;
  canMark: boolean;
  rows: AttendanceSheetRow[];
}

export interface AttendanceMark {
  /** Student profile ID. */
  studentId: string;
  status: AttendanceStatus;
  note?: string | null;
}

/** PUT /api/classes/:classId/attendance/:date — the whole class for one day (S10-2). */
export interface SaveAttendanceRequest {
  records: AttendanceMark[];
}

export interface AttendanceSummaryRow {
  student: SubmissionStudent;
  totals: AttendanceTotals;
}

/** GET /api/classes/:classId/attendance/summary?from&to */
export interface AttendanceSummaryResponse {
  class: { id: string; name: string };
  from: string;
  to: string;
  /** Days in the period on which attendance was taken. */
  daysMarked: number;
  rows: AttendanceSummaryRow[];
}

export interface MyAttendanceRecord {
  date: string;
  status: AttendanceStatus;
  note: string | null;
}

export interface MyClassAttendance {
  class: { id: string; name: string };
  totals: AttendanceTotals;
  /** Newest first. */
  records: MyAttendanceRecord[];
}

/** GET /api/me/attendance — the student's own attendance in their classes (ATT-02). */
export interface MyAttendanceResponse {
  classes: MyClassAttendance[];
}
