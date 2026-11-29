import { DashboardSectionPage, sectionParams } from '@/components/dashboard/dashboard-pages';

export function generateStaticParams() {
  return sectionParams('admin');
}

export default function Page({ params }: PageProps<'/admin/[section]'>) {
  return <DashboardSectionPage role="admin" params={params} />;
}
