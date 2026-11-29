import type { AuthUser, LoginResponse } from '@dhiyora/types';
import { meResponseSchema } from '@dhiyora/validation';
import { apiFetch } from './client';

export async function fetchCurrentUser(): Promise<AuthUser> {
  return meResponseSchema.parse(await apiFetch('/auth/me')).user;
}

export async function signInWithGoogle(credential: string): Promise<AuthUser> {
  const res = await apiFetch<LoginResponse>('/auth/google', {
    method: 'POST',
    body: { credential },
  });
  return res.user;
}

export function signOut(): Promise<void> {
  return apiFetch<void>('/auth/logout', { method: 'POST' });
}
