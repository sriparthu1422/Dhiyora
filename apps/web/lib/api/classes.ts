import type {
  ClassDetail,
  ClassEnrollment,
  ClassEnrollmentsResponse,
  ClassesResponse,
  ClassInvitation,
  ClassInvitationsResponse,
  ClassResponse,
  ClassSummary,
  CreateClassRequest,
  CreateSchoolRequest,
  EnrollmentStatus,
  JoinClassResponse,
  MyEnrollment,
  MyEnrollmentsResponse,
  SchoolsResponse,
  SchoolSummary,
  SchoolTeacher,
  SchoolTeachersResponse,
  SubjectSummary,
  UpdateClassRequest,
} from '@dhiyora/types';
import { apiFetch } from './client';

const id = encodeURIComponent;

// ── Schools ────────────────────────────────────────────────────────────

export async function fetchAdminSchools(): Promise<SchoolSummary[]> {
  return (await apiFetch<SchoolsResponse>('/schools')).schools;
}

export function createSchool(input: CreateSchoolRequest): Promise<SchoolSummary> {
  return apiFetch<SchoolSummary>('/schools', { method: 'POST', body: input });
}

export async function fetchSchoolTeachers(schoolId: string): Promise<SchoolTeacher[]> {
  return (await apiFetch<SchoolTeachersResponse>(`/schools/${id(schoolId)}/teachers`)).teachers;
}

export async function fetchSchoolClasses(schoolId: string): Promise<ClassSummary[]> {
  return (await apiFetch<ClassesResponse>(`/schools/${id(schoolId)}/classes`)).classes;
}

// ── Classes (teacher) ──────────────────────────────────────────────────

export async function fetchTeachingClasses(): Promise<ClassSummary[]> {
  return (await apiFetch<ClassesResponse>('/me/teaching-classes')).classes;
}

export async function createClass(
  schoolId: string,
  input: CreateClassRequest,
): Promise<ClassDetail> {
  return (
    await apiFetch<ClassResponse>(`/schools/${id(schoolId)}/classes`, {
      method: 'POST',
      body: input,
    })
  ).class;
}

export async function fetchClass(classId: string): Promise<ClassDetail> {
  return (await apiFetch<ClassResponse>(`/classes/${id(classId)}`)).class;
}

export async function updateClass(
  classId: string,
  input: UpdateClassRequest,
): Promise<ClassDetail> {
  return (
    await apiFetch<ClassResponse>(`/classes/${id(classId)}`, { method: 'PATCH', body: input })
  ).class;
}

export async function classAction(
  classId: string,
  action: 'archive' | 'restore' | 'code/rotate',
): Promise<ClassDetail> {
  return (await apiFetch<ClassResponse>(`/classes/${id(classId)}/${action}`, { method: 'POST' }))
    .class;
}

export function addSubject(classId: string, name: string): Promise<SubjectSummary> {
  return apiFetch<SubjectSummary>(`/classes/${id(classId)}/subjects`, {
    method: 'POST',
    body: { name },
  });
}

export function renameSubject(
  classId: string,
  subjectId: string,
  name: string,
): Promise<SubjectSummary> {
  return apiFetch<SubjectSummary>(`/classes/${id(classId)}/subjects/${id(subjectId)}`, {
    method: 'PATCH',
    body: { name },
  });
}

export function removeSubject(classId: string, subjectId: string): Promise<void> {
  return apiFetch<void>(`/classes/${id(classId)}/subjects/${id(subjectId)}`, {
    method: 'DELETE',
  });
}

export async function fetchClassEnrollments(
  classId: string,
  status?: EnrollmentStatus,
): Promise<ClassEnrollment[]> {
  const query = status ? `?status=${status}` : '';
  return (await apiFetch<ClassEnrollmentsResponse>(`/classes/${id(classId)}/enrollments${query}`))
    .enrollments;
}

export function decideEnrollment(
  classId: string,
  enrollmentId: string,
  decision: 'approve' | 'reject' | 'remove',
): Promise<void> {
  return apiFetch<void>(`/classes/${id(classId)}/enrollments/${id(enrollmentId)}/${decision}`, {
    method: 'POST',
  });
}

export async function fetchClassInvitations(classId: string): Promise<ClassInvitation[]> {
  return (await apiFetch<ClassInvitationsResponse>(`/classes/${id(classId)}/invitations`))
    .invitations;
}

export function inviteStudent(classId: string, email: string): Promise<ClassInvitation> {
  return apiFetch<ClassInvitation>(`/classes/${id(classId)}/invitations`, {
    method: 'POST',
    body: { email },
  });
}

export function revokeClassInvitation(classId: string, invitationId: string): Promise<void> {
  return apiFetch<void>(`/classes/${id(classId)}/invitations/${id(invitationId)}/revoke`, {
    method: 'POST',
  });
}

// ── Enrollment (student) ───────────────────────────────────────────────

export async function fetchMyEnrollments(): Promise<MyEnrollment[]> {
  return (await apiFetch<MyEnrollmentsResponse>('/me/enrollments')).enrollments;
}

export async function joinClass(code: string): Promise<MyEnrollment> {
  return (
    await apiFetch<JoinClassResponse>('/enrollments/join', { method: 'POST', body: { code } })
  ).enrollment;
}

/** Query keys shared by the class screens, so a change refreshes every list that shows it. */
export const classKeys = {
  all: ['classes'] as const,
  teaching: ['classes', 'teaching'] as const,
  detail: (classId: string) => ['classes', 'detail', classId] as const,
  enrollments: (classId: string) => ['classes', 'enrollments', classId] as const,
  invitations: (classId: string) => ['classes', 'invitations', classId] as const,
  mine: ['classes', 'mine'] as const,
  school: (schoolId: string) => ['classes', 'school', schoolId] as const,
};
