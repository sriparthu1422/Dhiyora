'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { fetchMyAccess, ROLE_LABEL } from '@/lib/api/access';
import { SignOutButton } from './sign-out-button';

/**
 * Signed-in home until the role dashboards arrive (Sprint 5). Users without any role are sent to
 * onboarding; the API enforces every permission regardless of what is shown here.
 */
export function AccountSummary() {
  const router = useRouter();
  const { data: user, error, isPending, signedOut } = useCurrentUser();
  const hasRoles = (user?.roles.length ?? 0) > 0;
  const access = useQuery({
    queryKey: ['me', 'access'],
    queryFn: fetchMyAccess,
    enabled: hasRoles,
  });

  useEffect(() => {
    if (user && !hasRoles) router.replace('/onboarding');
  }, [user, hasRoles, router]);

  if (isPending || signedOut || (user && !hasRoles)) {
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
        <dd>
          <ul data-testid="user-roles" className="space-y-1">
            {(access.data ?? []).map((m) => (
              <li key={m.schoolId ?? 'platform'}>
                {m.roles.map((r) => ROLE_LABEL[r]).join(', ')} —{' '}
                {m.schoolName ?? 'all schools (platform)'}
              </li>
            ))}
          </ul>
        </dd>
      </dl>
      <p className="text-sm text-slate-600">Your dashboard will appear here in the next release.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/profile"
          className="rounded-full border border-brand-indigo px-5 py-2 text-sm font-semibold text-brand-indigo hover:bg-brand-lavender focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky"
        >
          Edit profile
        </Link>
        <SignOutButton />
      </div>
    </section>
  );
}
