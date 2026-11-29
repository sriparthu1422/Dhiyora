'use client';

import type { AuthUser } from '@dhiyora/types';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { fetchCurrentUser } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';
import { SignOutButton } from './sign-out-button';

function roleLabel(user: AuthUser): string {
  if (user.roles.length === 0) return 'No role assigned yet';
  return user.roles
    .map((r) => (r.schoolId ? r.role.toLowerCase() : `platform ${r.role.toLowerCase()}`))
    .join(', ');
}

/**
 * Signed-in placeholder shown until the role dashboards arrive (Sprint 5).
 * The API decides whether the session is valid; on 401 the user is sent to the login page.
 */
export function AccountSummary() {
  const router = useRouter();
  const {
    data: user,
    error,
    isPending,
  } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: fetchCurrentUser,
    retry: false,
  });

  const unauthorized = error instanceof ApiError && error.status === 401;
  useEffect(() => {
    if (unauthorized) router.replace('/login');
  }, [unauthorized, router]);

  if (isPending || unauthorized) {
    return <p className="text-slate-600">Loading your account…</p>;
  }
  if (error) {
    return (
      <p role="alert" className="rounded-lg bg-brand-lavender px-4 py-3 text-brand-indigo">
        Could not load your account. Please try again.
      </p>
    );
  }

  return (
    <section
      aria-labelledby="account-heading"
      className="space-y-4 rounded-2xl border border-brand-lavender p-6"
    >
      <h2 id="account-heading" className="text-2xl font-semibold text-slate-900">
        Welcome, <span data-testid="user-name">{user.name}</span>
      </h2>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="font-medium text-slate-600">Email</dt>
        <dd data-testid="user-email">{user.email}</dd>
        <dt className="font-medium text-slate-600">Access</dt>
        <dd data-testid="user-roles">{roleLabel(user)}</dd>
      </dl>
      <p className="text-sm text-slate-600">
        Your dashboard will appear here once your school gives you access.
      </p>
      <SignOutButton />
    </section>
  );
}
