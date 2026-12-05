import { DashboardOverview } from '@/components/dashboard/dashboard-pages';

export const metadata = { title: 'Administrator dashboard — Dhiyora' };

export default function Page() {
  return <DashboardOverview role="admin" />;
}
