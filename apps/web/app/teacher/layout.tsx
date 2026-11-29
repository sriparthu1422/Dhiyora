import { AppShell } from '@/components/app-shell/app-shell';

export default function Layout({ children }: LayoutProps<'/teacher'>) {
  return <AppShell role="teacher">{children}</AppShell>;
}
