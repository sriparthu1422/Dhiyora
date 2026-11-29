'use client';

import Script from 'next/script';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { signInWithGoogle } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';

interface GoogleCredentialResponse {
  credential: string;
}

interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        ux_mode?: 'popup' | 'redirect';
      }): void;
      renderButton(
        parent: HTMLElement,
        options: { theme?: string; size?: string; text?: string; shape?: string; width?: number },
      ): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

/**
 * "Sign in with Google" button (Google Identity Services). The ID token it returns is sent to the
 * API, which verifies it with Google and sets the session cookie.
 */
export function GoogleSignIn({ clientId, next }: { clientId: string; next: string }) {
  const router = useRouter();
  const buttonRef = useRef<HTMLDivElement>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [status, setStatus] = useState<'idle' | 'signing-in' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const handleCredential = useCallback(
    async ({ credential }: GoogleCredentialResponse) => {
      setStatus('signing-in');
      try {
        await signInWithGoogle(credential);
        router.replace(next);
        router.refresh();
      } catch (error) {
        setStatus('error');
        setMessage(
          error instanceof ApiError
            ? error.message
            : 'Sign-in failed. Check your connection and try again.',
        );
      }
    },
    [next, router],
  );

  useEffect(() => {
    const google = window.google;
    if (!scriptReady || !google || !buttonRef.current) return;
    google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => void handleCredential(response),
      ux_mode: 'popup',
    });
    google.accounts.id.renderButton(buttonRef.current, {
      theme: 'outline',
      size: 'large',
      text: 'signin_with',
      shape: 'pill',
      width: 280,
    });
  }, [scriptReady, clientId, handleCredential]);

  return (
    <div className="flex flex-col items-center gap-4">
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
      />
      <div ref={buttonRef} data-testid="google-sign-in-button" className="min-h-11" />
      {!scriptReady && <p className="text-sm text-slate-600">Loading Google sign-in…</p>}
      {status === 'signing-in' && (
        <p role="status" className="text-sm text-brand-violet">
          Signing you in…
        </p>
      )}
      {status === 'error' && (
        <p
          role="alert"
          className="rounded-lg bg-brand-lavender px-4 py-2 text-sm font-medium text-brand-indigo"
        >
          {message}
        </p>
      )}
    </div>
  );
}
