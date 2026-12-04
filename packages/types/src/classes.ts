/**
 * School and class management contracts (Sprint 6 — Phase 1.6).
 */
import type { SchoolRef } from './access.js';

export type SchoolStatus = 'ACTIVE' | 'INACTIVE';
export type EnrollmentStatus = 'PENDING' | 'ACTIVE' | 'REJECTED' | 'REMOVED' | 'EXPIRED';

// ── Schools ────────────────────────────────────────────────────────────

/** A school as seen by its administrators (or the platform administrator). */
export interface SchoolSummary {
  id: string;
  name: string;
  code: string;
  status: SchoolStatus;
  createdAt: string;
  counts: { teachers: number; students: number; classes: number };
}

/** POST /api/schools (platform administrator only) */
export interface CreateSchoolRequest {
  name: string;
  /** Short unique code, lowercase letters, digits and hyphens, e.g. `greenfield-high`. */
  code: string;
}

/** GET /api/schools — the schools the user administers (every school for the platform admin). */
export interface SchoolsResponse {
  schools: SchoolSummary[];
}

/** A teacher in a school (administrator view). */
export interface SchoolTeacher {
  userId: string;
  name: string;
  email: string;
  title: string | null;
  classCount: number;
  joinedAt: string;
}

/** GET /api/schools/:schoolId/teachers */
export interface SchoolTeachersResponse {
  teachers: SchoolTeacher[];
}

// ── Classes ────────────────────────────────────────────────────────────

export interface SubjectSummary {
  id: string;
  name: string;
}

/** A class in a list (teacher's classes, or a school's classes for administrators). */
export interface ClassSummary {
  id: string;
  name: string;
  description: string | null;
  school: SchoolRef;
  teacher: { name: string };
  archived: boolean;
  createdAt: string;
  counts: { students: number; pendingRequests: number; subjects: number };
}

/** GET /api/me/teaching-classes, GET /api/schools/:schoolId/classes */
export interface ClassesResponse {
  classes: ClassSummary[];
}

/**
 * One class. `manage` is present only for the class's teacher and school administrators;
 * enrolled students see the class without its code and settings.
 */
export interface ClassDetail {
  id: string;
  name: string;
  description: string | null;
  school: SchoolRef;
  teacher: { name: string };
  archived: boolean;
  createdAt: string;
  subjects: SubjectSummary[];
  /** What the viewer may do: `teach` = the class's teacher, `administer` = school admin (read-only). */
  viewerRole: 'teach' | 'administer' | 'student';
  manage: {
    classCode: string;
    codeExpiresAt: string | null;
    joinRequiresApproval: boolean;
    counts: { students: number; pendingRequests: number };
  } | null;
}

/** GET /api/classes/:classId, PATCH /api/classes/:classId */
export interface ClassResponse {
  class: ClassDetail;
}

/** POST /api/schools/:schoolId/classes */
export interface CreateClassRequest {
  name: string;
  description?: string | null;
  joinRequiresApproval?: boolean;
}

/** PATCH /api/classes/:classId */
export interface UpdateClassRequest {
  name?: string;
  description?: string | null;
  joinRequiresApproval?: boolean;
  /** ISO date-time in the future, or null for a code that does not expire. */
  codeExpiresAt?: string | null;
}

/** POST/PATCH /api/classes/:classId/subjects[/:subjectId] */
export interface SubjectRequest {
  name: string;
}

// ── Enrollments ────────────────────────────────────────────────────────

/** A student's enrollment in a class, as seen by the teacher or school administrators. */
export interface ClassEnrollment {
  id: string;
  status: EnrollmentStatus;
  student: { userId: string; name: string; email: string };
  requestedAt: string;
  decidedAt: string | null;
  /** When an unanswered request expires (pending requests only). */
  expiresAt: string | null;
}

/** GET /api/classes/:classId/enrollments */
export interface ClassEnrollmentsResponse {
  enrollments: ClassEnrollment[];
}

/** POST /api/enrollments/join */
export interface JoinClassRequest {
  /** The class code shared by the teacher (case, spaces and hyphens are ignored). */
  code: string;
}

/** The signed-in student's own enrollment (any status). */
export interface MyEnrollment {
  id: string;
  status: EnrollmentStatus;
  requestedAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
  class: {
    id: string;
    name: string;
    description: string | null;
    school: SchoolRef;
    teacher: { name: string };
    /** Listed for active enrollments only. */
    subjects: SubjectSummary[];
  };
}

/** GET /api/me/enrollments */
export interface MyEnrollmentsResponse {
  enrollments: MyEnrollment[];
}

/** POST /api/enrollments/join */
export interface JoinClassResponse {
  enrollment: MyEnrollment;
}

// ── Class invitations ─────────────────────────────────────────────────

/** POST /api/classes/:classId/invitations */
export interface CreateClassInvitationRequest {
  email: string;
}

export interface ClassInvitation {
  id: string;
  email: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
  invitedBy: { name: string };
}

/** GET /api/classes/:classId/invitations */
export interface ClassInvitationsResponse {
  invitations: ClassInvitation[];
}
