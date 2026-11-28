import { SystemStatus } from '@/components/system-status';

// Sprint 1 foundation page: confirms the web app, API and database are connected.
// Replaced by the login page and role dashboards in later sprints.
export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <header className="space-y-2">
        <h1 className="text-4xl font-bold tracking-tight text-brand-indigo">Dhiyora</h1>
        <p className="text-lg text-slate-700">Classroom and learning management platform</p>
      </header>
      <SystemStatus />
    </main>
  );
}
