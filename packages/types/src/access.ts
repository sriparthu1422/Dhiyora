/**
 * Access, onboarding and profile contracts (Sprint 4 — roles, permissions and onboarding).
 */
import type { RoleName } from './auth.js';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';
export type AccessRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
/** Roles that can be granted by a school invitation in Layer 1 (students join through classes). */
export type InvitableRole = Extract<RoleName, 'ADMIN' | 'TEACHER'>;

export interface SchoolRef {
  id: string;
  name: string;
}

/** The user's roles and effective permissions in one school, or platform-wide (schoolId null). */
export interface Membership {
  schoolId: string | null;
  schoolName: string | null;
  roles: RoleName[];
  permissions: string[];
  /** S11-5: whether new classes in this school start with join approval on (null platform-wide). */
  defaultJoinRequiresApproval: boolean | null;
}

/** GET /api/me/access */
export interface MyAccessResponse {
  memberships: Membership[];
}

/** An invitation addressed to the signed-in user. */
export interface MyInvitation {
  id: string;
  school: SchoolRef;
  role: RoleName;
  /** Set for a student invitation to a class (Sprint 6). */
  class: { id: string; name: string } | null;
  invitedBy: { name: string };
  expiresAt: string;
}

/** GET /api/me/invitations */
export interface MyInvitationsResponse {
  invitations: MyInvitation[];
}

/** POST /api/schools/:schoolId/invitations */
export interface CreateInvitationRequest {
  email: string;
  role: InvitableRole;
}

/** An invitation as seen by the school's administrators. */
export interface SchoolInvitation {
  id: string;
  email: string;
  role: RoleName;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  invitedBy: { name: string };
}

/** GET /api/schools/:schoolId/invitations */
export interface SchoolInvitationsResponse {
  invitations: SchoolInvitation[];
}

/** POST /api/access-requests */
export interface CreateAccessRequestRequest {
  schoolCode: string;
  message?: string;
}

export interface AccessRequestSummary {
  id: string;
  user: { id: string; name: string; email: string };
  school: SchoolRef;
  role: RoleName;
  status: AccessRequestStatus;
  message: string | null;
  createdAt: string;
  decidedAt: string | null;
}

/** GET /api/me/access-requests, GET /api/schools/:schoolId/access-requests */
export interface AccessRequestsResponse {
  requests: AccessRequestSummary[];
}

export interface TeacherProfileSummary {
  schoolId: string;
  schoolName: string;
  title: string | null;
  bio: string | null;
}

export interface StudentProfileSummary {
  schoolId: string;
  schoolName: string;
  studentNumber: string | null;
  gradeLevel: string | null;
}

export interface Profile {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  teacherProfiles: TeacherProfileSummary[];
  studentProfiles: StudentProfileSummary[];
}

/** GET /api/me/profile, PATCH /api/me/profile */
export interface ProfileResponse {
  profile: Profile;
}

/** PATCH /api/me/profile */
export interface UpdateProfileRequest {
  name?: string;
  teacherProfile?: { schoolId: string; title?: string | null; bio?: string | null };
}
