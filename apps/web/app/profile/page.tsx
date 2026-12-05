import { ThemeToggle, Wordmark } from '@dhiyora/ui';
import Link from 'next/link';
import { ProfileForm } from '@/components/profile/profile-form';

export const metadata = { title: 'Your profile — Dhiyora' };

export default function ProfilePage() {
  return (
    <main className="flex-1 bg-muted">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
        <header className="flex items-center justify-between">
          <Link href="/" className="rounded-md focus-visible:outline-2 focus-visible:outline-ring">
            <Wordmark />
          </Link>
          <ThemeToggle />
        </header>
        <h1 className="text-2xl font-semibold tracking-tight">Your profile</h1>
        <ProfileForm />
      </div>
    </main>
  );
}
