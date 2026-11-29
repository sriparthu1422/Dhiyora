import { connection } from 'next/server';
import { Suspense } from 'react';
import { GoogleSignIn } from '@/components/auth/google-sign-in';
import { Wordmark } from '@/components/brand/wordmark';
import { safeNextPath } from '@/lib/auth-routes';

export const metadata = { title: 'Sign in — Dhiyora' };

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm space-y-8 rounded-2xl border border-brand-lavender p-8 text-center shadow-sm">
        <header className="space-y-2">
          <Wordmark />
          <h1 className="text-lg font-semibold text-slate-900">Sign in to Dhiyora</h1>
          <p className="text-sm text-slate-600">Use your school Google account.</p>
        </header>
        <Suspense fallback={<p className="text-sm text-slate-600">Loading…</p>}>
          <SignInOptions searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function SignInOptions({ searchParams }: Pick<PageProps<'/login'>, 'searchParams'>) {
  // Read configuration at request time (not baked into the build).
  await connection();
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const { next } = await searchParams;
  const nextPath = safeNextPath(typeof next === 'string' ? next : null);

  if (!clientId) {
    return (
      <p role="alert" className="rounded-lg bg-brand-lavender px-4 py-3 text-sm text-brand-indigo">
        Google sign-in is not configured. Set GOOGLE_CLIENT_ID in the server environment.
      </p>
    );
  }
  return <GoogleSignIn clientId={clientId} next={nextPath} />;
}
