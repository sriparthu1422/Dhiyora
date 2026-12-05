import type { AttendanceTotals } from './attendance.js';
import type { RoleName, UserStatus } from './auth.js';
import type { SchoolStatus } from './classes.js';

/** Admin dashboard (Sprint 11, ADR 0013). */

/** A page of a list (`?page=1`, 25 per page). */
export interface PageInfo {
  total: number;
  page: number;
  pageSize: number;
}

// ── Users (S11-1, S11-2, S11-3) ────────────────────────────────────────

export interface AdminUserRole {
  role: RoleName;
  /** Null for the platform administrator role. */
  schoolId: string | null;
  schoolName: string | null;
}

/** A user account as an administrator sees it. */
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  status: UserStatus;
  suspendedAt: string | null;
  createdAt: string;
  /** On a school's list, only the roles in that school; on the platform list, every role. */
  roles: AdminUserRole[];
  /** What the viewer may do. The server checks again on every action. */
  actions: {
    suspend: boolean;
    reactivate: boolean;
    /** Roles the viewer may remove in this school (empty on the platform list). */
    remove: RoleName[];
  };
}

/** GET /api/schools/:schoolId/users and GET /api/users (platform administrator) */
export interface AdminUsersResponse extends PageInfo {
  users: AdminUser[];
}

/** POST /api/users/:userId/suspend */
export interface SuspendUserRequest {
  reason: string;
}

/** POST /api/users/:userId/suspend|reactivate */
export interface UserStatusResponse {
  id: string;
  status: UserStatus;
  suspendedAt: string | null;
}

/** POST /api/schools/:schoolId/users/:userId/remove-role */
export interface RemoveRoleRequest {
  role: RoleName;
}

export interface RemoveRoleResponse {
  role: RoleName;
  /** Student enrollments in the school that were ended. */
  endedEnrollments: number;
}

// ── Students ───────────────────────────────────────────────────────────

export interface AdminStudent {
  userId: string;
  name: string;
  email: string;
  status: UserStatus;
  joinedAt: string;
  activeClasses: number;
  /** Attendance in the school over the last 30 days. */
  attendance: AttendanceTotals;
}

/** GET /api/schools/:schoolId/students */
export interface AdminStudentsResponse extends PageInfo {
  students: AdminStudent[];
  attendanceFrom: string;
  attendanceTo: string;
}

// ── Overview (S11-7) ───────────────────────────────────────────────────

/** GET /api/schools/:schoolId/overview */
export interface SchoolOverviewResponse {
  school: { id: string; name: string; timezone: string };
  counts: { teachers: number; students: number; classes: number };
  pending: { joinRequests: number; accessRequests: number };
  attendance: { from: string; to: string; totals: AttendanceTotals };
  /** The 5 latest audit entries, or null without permission to read the audit log. */
  recentActivity: AuditEntry[] | null;
}

// ── Reports (S11-4) ────────────────────────────────────────────────────

export interface ReportClass {
  id: string;
  name: string;
  archived: boolean;
  teacherName: string;
}

export interface ReportPerson {
  id: string;
  name: string;
  email: string;
}

export interface AttendanceReportClassRow {
  class: ReportClass;
  students: number;
  daysMarked: number;
  totals: AttendanceTotals;
}

export interface AttendanceReportStudentRow {
  student: ReportPerson;
  class: { id: string; name: string };
  totals: AttendanceTotals;
}

/** GET /api/schools/:schoolId/reports/attendance?from&to */
export interface AttendanceReportResponse {
  from: string;
  to: string;
  timezone: string;
  totals: AttendanceTotals;
  classes: AttendanceReportClassRow[];
  /** Up to 10 students with the lowest attendance rate in a class. */
  lowest: AttendanceReportStudentRow[];
}

export interface ResultsReportStudentRow {
  student: ReportPerson;
  /** Graded items that count for this student (best quiz attempt; returned work). */
  items: number;
  marks: number;
  maxMarks: number;
  /** Percentage (whole number), or null with nothing graded. */
  average: number | null;
}

export interface ResultsReportClassRow {
  class: ReportClass;
  gradedItems: number;
  /** Mean of the students' averages (whole number), or null with nothing graded. */
  average: number | null;
  students: ResultsReportStudentRow[];
}

/** GET /api/schools/:schoolId/reports/results?from&to */
export interface ResultsReportResponse {
  from: string;
  to: string;
  timezone: string;
  classes: ResultsReportClassRow[];
}

// ── Settings (S11-5) ───────────────────────────────────────────────────

export interface SchoolSettings {
  id: string;
  name: string;
  /** Read-only. */
  code: string;
  /** Read-only (S11-8). */
  status: SchoolStatus;
  timezone: string;
  defaultJoinRequiresApproval: boolean;
  updatedAt: string;
}

/** GET|PATCH /api/schools/:schoolId/settings */
export interface SchoolSettingsResponse {
  settings: SchoolSettings;
}

export interface UpdateSchoolSettingsRequest {
  name?: string;
  timezone?: string;
  defaultJoinRequiresApproval?: boolean;
}

// ── Audit log (S11-6) ──────────────────────────────────────────────────

export interface AuditEntry {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string;
  actor: ReportPerson | null;
  school: { id: string; name: string } | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
}

/** GET /api/audit-logs */
export interface AuditLogResponse {
  entries: AuditEntry[];
  nextCursor: string | null;
}
