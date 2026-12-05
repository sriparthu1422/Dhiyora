import { DashboardSectionPage, sectionParams } from '@/components/dashboard/dashboard-pages';

export function generateStaticParams() {
  return sectionParams('student');
}

export default function Page({ params }: PageProps<'/student/[section]'>) {
  return <DashboardSectionPage role="student" params={params} />;
}
