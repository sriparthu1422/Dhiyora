import { SystemStatus } from '@/components/system-status';
import { Wordmark } from '@/components/brand/wordmark';

export const metadata = { title: 'System status — Dhiyora' };

// Public page: confirms the web app, API and database are connected.
export default function StatusPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <header className="space-y-2">
        <Wordmark />
        <h1 className="text-lg text-slate-700">System status</h1>
      </header>
      <SystemStatus />
    </main>
  );
}
