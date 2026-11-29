'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { fetchCurrentUser } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';

/**
 * The signed-in user. Sends the browser to /login when the API reports no valid session
 * (401) or a suspended account (403). The API remains the authority; this only routes the UI.
 */
export function useCurrentUser() {
  const router = useRouter();
  const query = useQuery({ queryKey: ['auth', 'me'], queryFn: fetchCurrentUser, retry: false });
  const signedOut =
    query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403);

  useEffect(() => {
    if (signedOut) router.replace('/login');
  }, [signedOut, router]);

  return { ...query, signedOut };
}
