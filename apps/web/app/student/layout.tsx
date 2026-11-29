import { AppShell } from '@/components/app-shell/app-shell';

export default function Layout({ children }: LayoutProps<'/student'>) {
  return <AppShell role="student">{children}</AppShell>;
}
