import { AccountSummary } from '@/components/auth/account-summary';
import { Wordmark } from '@/components/brand/wordmark';

// Signed-in home. Replaced by the role dashboards in Sprint 5.
export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <header className="space-y-2">
        <Wordmark />
        <p className="text-lg text-slate-700">Classroom and learning management platform</p>
      </header>
      <AccountSummary />
    </main>
  );
}
