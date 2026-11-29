'use client';

import { useCurrentUser } from '@/hooks/use-current-user';

/** "Welcome back, <name>" — reads the signed-in user already loaded by the app shell. */
export function WelcomeName() {
  const { data: user } = useCurrentUser();
  return <span data-testid="welcome">Welcome back{user ? `, ${user.name}` : ''}.</span>;
}
