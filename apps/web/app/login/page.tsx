import {
  Alert,
  AlertDescription,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  LoadingState,
  ThemeToggle,
  Wordmark,
} from '@dhiyora/ui';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { GoogleSignIn } from '@/components/auth/google-sign-in';
import { safeNextPath } from '@/lib/auth-routes';

export const metadata = { title: 'Sign in — Dhiyora' };

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <main className="relative flex flex-1 items-center justify-center bg-muted px-4 py-16">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-sm text-center">
        <CardHeader className="items-center gap-2">
          <Wordmark size="lg" />
          <CardTitle>
            <h1 className="text-lg">Sign in to Dhiyora</h1>
          </CardTitle>
          <CardDescription>Use your school Google account.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<LoadingState />}>
            <SignInOptions searchParams={searchParams} />
          </Suspense>
        </CardContent>
      </Card>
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
      <Alert variant="destructive">
        <AlertDescription>
          Google sign-in is not configured. Set GOOGLE_CLIENT_ID in the server environment.
        </AlertDescription>
      </Alert>
    );
  }
  return <GoogleSignIn clientId={clientId} next={nextPath} />;
}
