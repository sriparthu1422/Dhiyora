import { ThemeToggle, Wordmark } from '@dhiyora/ui';
import { SystemStatus } from '@/components/system-status';

export const metadata = { title: 'System status — Dhiyora' };

// Public page: confirms the web app, API and database are connected.
export default function StatusPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <header className="flex items-center justify-between">
        <div className="space-y-1">
          <Wordmark size="lg" />
          <h1 className="text-lg text-muted-foreground">System status</h1>
        </div>
        <ThemeToggle />
      </header>
      <SystemStatus />
    </main>
  );
}
