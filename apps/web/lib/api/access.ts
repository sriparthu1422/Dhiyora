import type {
  AccessRequestSummary,
  AccessRequestsResponse,
  CreateAccessRequestRequest,
  Membership,
  MyAccessResponse,
  MyInvitation,
  MyInvitationsResponse,
  Profile,
  ProfileResponse,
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

export const ROLE_LABEL: Record<string, string> = {
  ADMIN: 'Administrator',
  TEACHER: 'Teacher',
  STUDENT: 'Student',
};
