import { AppShell } from '@/components/app-shell/app-shell';

export default function Layout({ children }: LayoutProps<'/admin'>) {
  return <AppShell role="admin">{children}</AppShell>;
}
