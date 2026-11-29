'use client';

import { ErrorState, LoadingState } from '@dhiyora/ui';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { dashboardPath, dashboardsFor } from '@/lib/navigation';

/** Sends a signed-in user to their dashboard (administrator first), or to onboarding without a role. */
export function HomeRedirect() {
  const router = useRouter();
  const { data: user, error, signedOut } = useCurrentUser();

  useEffect(() => {
    if (!user) return;
    const [first] = dashboardsFor(user.roles);
    router.replace(first ? dashboardPath(first) : '/onboarding');
  }, [user, router]);

  if (error && !signedOut) return <ErrorState className="m-6" />;
  return <LoadingState label="Opening Dhiyora…" className="flex-1" />;
}
