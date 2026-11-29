import { Wordmark } from '@/components/brand/wordmark';
import { Onboarding } from '@/components/onboarding/onboarding';

export const metadata = { title: 'Get started — Dhiyora' };

export default function OnboardingPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <Wordmark />
      <Onboarding />
    </main>
  );
}
