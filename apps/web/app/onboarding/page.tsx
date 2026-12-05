import { ThemeToggle, Wordmark } from '@dhiyora/ui';
import { Onboarding } from '@/components/onboarding/onboarding';

export const metadata = { title: 'Get started — Dhiyora' };

export default function OnboardingPage() {
  return (
    <main className="flex-1 bg-muted">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
        <header className="flex items-center justify-between">
          <Wordmark />
          <ThemeToggle />
        </header>
        <Onboarding />
      </div>
    </main>
  );
}
