'use client';

import { Button } from '@dhiyora/ui';
import { useQueryClient } from '@tanstack/react-query';
import { LogOutIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { signOut } from '@/lib/api/auth';

export function SignOutButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  async function handleClick() {
    setPending(true);
    try {
      await signOut();
    } finally {
      // Even if the request fails, drop cached user data and leave the signed-in area.
      queryClient.clear();
      router.replace('/login');
      router.refresh();
    }
  }

  return (
    <Button variant="outline" onClick={() => void handleClick()} disabled={pending}>
      <LogOutIcon aria-hidden />
      {pending ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
