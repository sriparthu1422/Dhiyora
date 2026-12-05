/**
 * Authentication contracts shared by the API and the web app (Sprint 3 — Phase 1.3).
 */

/** HttpOnly cookie holding the opaque session token. */
export const SESSION_COOKIE = 'dhiyora_session';
/** Readable cookie holding the CSRF token (double-submit pattern). */
export const CSRF_COOKIE = 'dhiyora_csrf';
/** Request header that must echo the CSRF cookie on state-changing requests. */
export const CSRF_HEADER = 'x-csrf-token';

export type RoleName = 'ADMIN' | 'TEACHER' | 'STUDENT';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface AuthUserRole {
  role: RoleName;
  /** Null for a platform-wide role. */
  schoolId: string | null;
}

/** The signed-in user as exposed to clients. */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  status: UserStatus;
  roles: AuthUserRole[];
}

/** POST /api/auth/google */
export interface GoogleLoginRequest {
  /** Google ID token (JWT) returned by Google Identity Services. */
  credential: string;
}

/** POST /api/auth/google, POST /api/auth/test-login */
export interface LoginResponse {
  user: AuthUser;
}

/** GET /api/auth/me */
export interface MeResponse {
  user: AuthUser;
}

/** GET /api/auth/csrf */
export interface CsrfResponse {
  csrfToken: string;
}

/** POST /api/auth/test-login — automated tests only (AUTH_TEST_MODE). */
export interface TestLoginRequest {
  email: string;
  name: string;
  /** Simulated Google subject ID. Defaults to one derived from the email. */
  subject?: string;
}

/** Standard API error body. */
export interface ApiErrorBody {
  statusCode: number;
  message: string;
  error?: string;
}
