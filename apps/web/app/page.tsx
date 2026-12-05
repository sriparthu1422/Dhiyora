import { HomeRedirect } from '@/components/auth/home-redirect';

// Signed-in entry point: forwards to the user's dashboard or to onboarding.
export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <HomeRedirect />
    </main>
  );
}
