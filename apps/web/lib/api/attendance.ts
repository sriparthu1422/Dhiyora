import type {
  AttendanceSheetResponse,
  AttendanceSummaryResponse,
  MyAttendanceResponse,
  SaveAttendanceRequest,
} from '@dhiyora/types';
import { apiFetch } from './client';

const id = encodeURIComponent;
const base = (classId: string) => `/classes/${id(classId)}/attendance`;

/** The marking sheet for a day; without a date, today in the school's time zone. */
export function fetchAttendanceSheet(
  classId: string,
  date: string | null,
): Promise<AttendanceSheetResponse> {
  return apiFetch<AttendanceSheetResponse>(
    date ? `${base(classId)}?date=${id(date)}` : base(classId),
  );
}

export function saveAttendance(
  classId: string,
  date: string,
  input: SaveAttendanceRequest,
): Promise<AttendanceSheetResponse> {
  return apiFetch<AttendanceSheetResponse>(`${base(classId)}/${id(date)}`, {
    method: 'PUT',
    body: input,
  });
}

export function fetchAttendanceSummary(
  classId: string,
  from: string,
  to: string,
): Promise<AttendanceSummaryResponse> {
  return apiFetch<AttendanceSummaryResponse>(
    `${base(classId)}/summary?from=${id(from)}&to=${id(to)}`,
  );
}

/** Same-origin link for the CSV download (S10-5); the browser sends the session cookie. */
export function attendanceExportUrl(classId: string, from: string, to: string): string {
  return `/api${base(classId)}/export?from=${id(from)}&to=${id(to)}`;
}

export function fetchMyAttendance(): Promise<MyAttendanceResponse> {
  return apiFetch<MyAttendanceResponse>('/me/attendance');
}

export const attendanceKeys = {
  all: ['attendance'] as const,
  sheet: (classId: string, date: string | null) =>
    ['attendance', 'sheet', classId, date ?? 'today'] as const,
  summary: (classId: string, from: string, to: string) =>
    ['attendance', 'summary', classId, from, to] as const,
  mine: ['attendance', 'mine'] as const,
};
