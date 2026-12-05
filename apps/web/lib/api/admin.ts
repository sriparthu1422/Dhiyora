import type {
  AdminStudentsResponse,
  AdminUsersResponse,
  AttendanceReportResponse,
  AuditLogResponse,
  RemoveRoleResponse,
  ResultsReportResponse,
  RoleName,
  SchoolOverviewResponse,
  SchoolSettingsResponse,
  UpdateSchoolSettingsRequest,
  UserStatusResponse,
} from '@dhiyora/types';
import { apiFetch } from './client';

/** Admin dashboard (Sprint 11). */

const id = encodeURIComponent;
const school = (schoolId: string) => `/schools/${id(schoolId)}`;

function query(params: Record<string, string | number | null | undefined>): string {
  const entries = Object.entries(params).filter(
    (e): e is [string, string | number] => e[1] !== null && e[1] !== undefined && e[1] !== '',
  );
  return entries.length === 0
    ? ''
    : `?${entries.map(([k, v]) => `${id(k)}=${id(String(v))}`).join('&')}`;
}

export interface UsersFilter {
  q: string;
  role: RoleName | '';
  status: 'ACTIVE' | 'SUSPENDED' | '';
  page: number;
}

/** A school's people, or every account (`schoolId` null, platform administrator only). */
export function fetchAdminUsers(
  schoolId: string | null,
  filter: UsersFilter,
): Promise<AdminUsersResponse> {
  const base = schoolId ? `${school(schoolId)}/users` : '/users';
  return apiFetch<AdminUsersResponse>(`${base}${query({ ...filter })}`);
}

export function suspendUser(userId: string, reason: string): Promise<UserStatusResponse> {
  return apiFetch<UserStatusResponse>(`/users/${id(userId)}/suspend`, {
    method: 'POST',
    body: { reason },
  });
}

export function reactivateUser(userId: string): Promise<UserStatusResponse> {
  return apiFetch<UserStatusResponse>(`/users/${id(userId)}/reactivate`, { method: 'POST' });
}

export function removeRole(
  schoolId: string,
  userId: string,
  role: RoleName,
): Promise<RemoveRoleResponse> {
  return apiFetch<RemoveRoleResponse>(`${school(schoolId)}/users/${id(userId)}/remove-role`, {
    method: 'POST',
    body: { role },
  });
}

export function fetchAdminStudents(
  schoolId: string,
  filter: { q: string; page: number },
): Promise<AdminStudentsResponse> {
  return apiFetch<AdminStudentsResponse>(`${school(schoolId)}/students${query({ ...filter })}`);
}

export function fetchOverview(schoolId: string): Promise<SchoolOverviewResponse> {
  return apiFetch<SchoolOverviewResponse>(`${school(schoolId)}/overview`);
}

export function fetchAttendanceReport(
  schoolId: string,
  from: string,
  to: string,
): Promise<AttendanceReportResponse> {
  return apiFetch<AttendanceReportResponse>(
    `${school(schoolId)}/reports/attendance${query({ from, to })}`,
  );
}

export function fetchResultsReport(
  schoolId: string,
  from: string,
  to: string,
): Promise<ResultsReportResponse> {
  return apiFetch<ResultsReportResponse>(
    `${school(schoolId)}/reports/results${query({ from, to })}`,
  );
}

/** Same-origin links for the CSV downloads; the browser sends the session cookie. */
export function reportExportUrl(
  schoolId: string,
  kind: 'attendance' | 'results',
  from: string,
  to: string,
): string {
  return `/api${school(schoolId)}/reports/${kind}/export${query({ from, to })}`;
}

export function classResultsExportUrl(classId: string): string {
  return `/api/classes/${id(classId)}/results/export`;
}

export function fetchSchoolSettings(schoolId: string): Promise<SchoolSettingsResponse> {
  return apiFetch<SchoolSettingsResponse>(`${school(schoolId)}/settings`);
}

export function updateSchoolSettings(
  schoolId: string,
  input: UpdateSchoolSettingsRequest,
): Promise<SchoolSettingsResponse> {
  return apiFetch<SchoolSettingsResponse>(`${school(schoolId)}/settings`, {
    method: 'PATCH',
    body: input,
  });
}

export interface AuditFilter {
  /** A school, or null for every school the user may read (platform-wide too, for the platform administrator). */
  schoolId: string | null;
  action: string;
  actor: string;
  from: string;
  to: string;
}

export function fetchAuditLog(
  filter: AuditFilter,
  before: string | null,
): Promise<AuditLogResponse> {
  return apiFetch<AuditLogResponse>(`/audit-logs${query({ ...filter, before })}`);
}

export const adminKeys = {
  all: ['admin'] as const,
  users: (schoolId: string | null, filter: UsersFilter) =>
    ['admin', 'users', schoolId ?? 'all', filter] as const,
  students: (schoolId: string, filter: { q: string; page: number }) =>
    ['admin', 'students', schoolId, filter] as const,
  overview: (schoolId: string) => ['admin', 'overview', schoolId] as const,
  attendance: (schoolId: string, from: string, to: string) =>
    ['admin', 'reports', 'attendance', schoolId, from, to] as const,
  results: (schoolId: string, from: string, to: string) =>
    ['admin', 'reports', 'results', schoolId, from, to] as const,
  settings: (schoolId: string) => ['admin', 'settings', schoolId] as const,
  audit: (filter: AuditFilter) => ['admin', 'audit', filter] as const,
};
