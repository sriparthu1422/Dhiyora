import { DashboardSectionPage, sectionParams } from '@/components/dashboard/dashboard-pages';

export function generateStaticParams() {
  return sectionParams('teacher');
}

export default function Page({ params }: PageProps<'/teacher/[section]'>) {
  return <DashboardSectionPage role="teacher" params={params} />;
}
