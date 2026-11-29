import { Wordmark } from '@/components/brand/wordmark';
import { ProfileForm } from '@/components/profile/profile-form';

export const metadata = { title: 'Your profile — Dhiyora' };

export default function ProfilePage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <Wordmark />
      <h1 className="text-2xl font-semibold text-slate-900">Your profile</h1>
      <ProfileForm />
    </main>
  );
}
