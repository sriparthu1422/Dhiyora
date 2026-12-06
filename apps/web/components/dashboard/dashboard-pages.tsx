import {
  Badge,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
} from '@dhiyora/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DASHBOARDS, type DashboardRole, dashboardPath } from '@/lib/navigation';
import { AdminOverviewPanel } from '../admin/admin-people';
import { WelcomeName } from './welcome-name';
import { LiveNowCard } from '../live/live-classes';

/** Dashboard home: welcome line and a card for every section of the dashboard. */
export function DashboardOverview({ role }: { role: DashboardRole }) {
  const config = DASHBOARDS[role];
  return (
    <>
      <PageHeader title={`${config.label} dashboard`} description={<WelcomeName />} />
      {role === 'admin' && <AdminOverviewPanel />}
      {role === 'student' && <LiveNowCard />}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="section-cards">
        {config.sections
          .filter((s) => s.slug)
          .map((section) => {
            const Icon = section.icon;
            return (
              <li key={section.slug}>
                <Link
                  href={dashboardPath(role, section.slug)}
                  className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Card className="h-full transition-colors hover:bg-muted">
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                          <Icon className="size-4" aria-hidden />
                        </span>
                        {section.availableIn && <Badge variant="info">{section.availableIn}</Badge>}
                      </div>
                      <CardTitle className="pt-2">{section.title}</CardTitle>
                      <CardDescription>{section.description}</CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              </li>
            );
          })}
      </ul>
    </>
  );
}

/** Sections not built yet; built sections have their own routes (e.g. /teacher/classes). */
export function placeholderSections(role: DashboardRole) {
  return DASHBOARDS[role].sections.filter((s) => s.slug && s.availableIn);
}

/** Static params for a dashboard's placeholder routes (at least one is required with Cache Components). */
export function sectionParams(role: DashboardRole) {
  return placeholderSections(role).map((s) => ({ section: s.slug }));
}

/**
 * One dashboard section. Unknown sections are 404s (Cache Components has no `dynamicParams`).
 * Params are awaited before any streaming starts, so an unknown section gets a real 404 status.
 */
export async function DashboardSectionPage({
  role,
  params,
}: {
  role: DashboardRole;
  params: Promise<{ section: string }>;
}) {
  const { section: slug } = await params;
  const section = placeholderSections(role).find((s) => s.slug === slug);
  if (!section) notFound();
  const Icon = section.icon;
  return (
    <>
      <PageHeader title={section.title} description={section.description} />
      <EmptyState
        icon={<Icon aria-hidden />}
        title={`${section.title} is on its way`}
        description={
          section.availableIn
            ? `This part of Dhiyora arrives in ${section.availableIn}.`
            : 'Nothing to show yet.'
        }
      />
    </>
  );
}
