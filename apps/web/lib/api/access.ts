import type {
  AccessRequestSummary,
  AccessRequestsResponse,
  AccessRequestStatus,
  CreateAccessRequestRequest,
  CreateInvitationRequest,
  Membership,
  MyAccessResponse,
  MyInvitation,
  MyInvitationsResponse,
  Profile,
  ProfileResponse,
  SchoolInvitation,
  SchoolInvitationsResponse,
  UpdateProfileRequest,
} from '@dhiyora/types';
import { apiFetch } from './client';

export async function fetchMyAccess(): Promise<Membership[]> {
  return (await apiFetch<MyAccessResponse>('/me/access')).memberships;
}

export async function fetchMyInvitations(): Promise<MyInvitation[]> {
  return (await apiFetch<MyInvitationsResponse>('/me/invitations')).invitations;
}

export function respondToInvitation(id: string, answer: 'accept' | 'decline'): Promise<void> {
  return apiFetch<void>(`/me/invitations/${encodeURIComponent(id)}/${answer}`, { method: 'POST' });
}

export async function fetchMyAccessRequests(): Promise<AccessRequestSummary[]> {
  return (await apiFetch<AccessRequestsResponse>('/me/access-requests')).requests;
}

export function requestTeacherAccess(
  input: CreateAccessRequestRequest,
): Promise<AccessRequestSummary> {
  return apiFetch<AccessRequestSummary>('/access-requests', { method: 'POST', body: input });
}

export async function fetchProfile(): Promise<Profile> {
  return (await apiFetch<ProfileResponse>('/me/profile')).profile;
}

export async function updateProfile(input: UpdateProfileRequest): Promise<Profile> {
  return (await apiFetch<ProfileResponse>('/me/profile', { method: 'PATCH', body: input })).profile;
}

// ── School administration (Teachers page) ─────────────────────────────

export async function fetchSchoolInvitations(schoolId: string): Promise<SchoolInvitation[]> {
  return (
    await apiFetch<SchoolInvitationsResponse>(
      `/schools/${encodeURIComponent(schoolId)}/invitations`,
    )
  ).invitations;
}

export function inviteToSchool(
  schoolId: string,
  input: CreateInvitationRequest,
): Promise<SchoolInvitation> {
  return apiFetch<SchoolInvitation>(`/schools/${encodeURIComponent(schoolId)}/invitations`, {
    method: 'POST',
    body: input,
  });
}

export function revokeSchoolInvitation(schoolId: string, invitationId: string): Promise<void> {
  return apiFetch<void>(
    `/schools/${encodeURIComponent(schoolId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { method: 'POST' },
  );
}

export async function fetchSchoolAccessRequests(
  schoolId: string,
  status?: AccessRequestStatus,
): Promise<AccessRequestSummary[]> {
  const query = status ? `?status=${status}` : '';
  return (
    await apiFetch<AccessRequestsResponse>(
      `/schools/${encodeURIComponent(schoolId)}/access-requests${query}`,
    )
  ).requests;
}

export function decideAccessRequest(
  schoolId: string,
  requestId: string,
  decision: 'approve' | 'reject',
): Promise<AccessRequestSummary> {
  return apiFetch<AccessRequestSummary>(
    `/schools/${encodeURIComponent(schoolId)}/access-requests/${encodeURIComponent(requestId)}/${decision}`,
    { method: 'POST' },
  );
}

export const ROLE_LABEL: Record<string, string> = {
  ADMIN: 'Administrator',
  TEACHER: 'Teacher',
  STUDENT: 'Student',
};
