'use client';

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ErrorState,
  LoadingState,
  Navbar,
  Separator,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  ThemeToggle,
  Wordmark,
} from '@dhiyora/ui';
import type { AuthUser } from '@dhiyora/types';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronsUpDownIcon, LogOutIcon, UserIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { signOut } from '@/lib/api/auth';
import { NotificationBell } from '../notifications/notifications';
import { DASHBOARDS, type DashboardRole, dashboardPath, dashboardsFor } from '@/lib/navigation';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Layout for the Teacher, Student and Admin dashboards: sidebar navigation, top bar with
 * dashboard switcher, theme switch and user menu. Hides the dashboard from users without the role;
 * the API enforces every permission independently.
 */
export function AppShell({ role, children }: { role: DashboardRole; children: ReactNode }) {
  const { data: user, isPending, error, signedOut } = useCurrentUser();

  if (isPending || signedOut)
    return <LoadingState label="Loading your dashboard…" className="flex-1" />;
  if (error) return <ErrorState className="m-6" />;

  const allowed = dashboardsFor(user.roles);
  if (!allowed.includes(role)) return <NoAccess dashboard={role} allowed={allowed} />;

  return (
    <SidebarProvider>
      <DashboardSidebar role={role} />
      <SidebarInset>
        <Navbar
          start={
            <>
              <SidebarTrigger aria-label="Toggle navigation" />
              <Separator orientation="vertical" className="mx-1 h-5" />
              <span className="truncate text-sm font-medium text-muted-foreground">
                {DASHBOARDS[role].label} dashboard
              </span>
            </>
          }
          end={
            <>
              <DashboardSwitcher current={role} allowed={allowed} />
              <NotificationBell role={role} />
              <ThemeToggle />
              <UserMenu user={user} />
            </>
          }
        />
        <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function DashboardSidebar({ role }: { role: DashboardRole }) {
  const pathname = usePathname();
  const config = DASHBOARDS[role];
  return (
    <Sidebar aria-label={`${config.label} navigation`}>
      <SidebarHeader className="px-4 py-3">
        <Link href={dashboardPath(role)} className="rounded-md focus-visible:outline-2">
          <Wordmark size="md" />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{config.label}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu data-testid="dashboard-nav">
              {config.sections.map((section) => {
                const href = dashboardPath(role, section.slug);
                // A section stays highlighted on its own sub-pages, e.g. /teacher/classes/<id>.
                const active =
                  pathname === href || (section.slug !== '' && pathname.startsWith(`${href}/`));
                const Icon = section.icon;
                return (
                  <SidebarMenuItem key={section.slug || 'overview'}>
                    <SidebarMenuButton asChild isActive={active} tooltip={section.title}>
                      <Link href={href} aria-current={active ? 'page' : undefined}>
                        <Icon aria-hidden />
                        <span>{section.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="px-4 py-3 text-xs text-muted-foreground">
        Dhiyora · Learning &amp; Classroom Platform
      </SidebarFooter>
    </Sidebar>
  );
}

function DashboardSwitcher({
  current,
  allowed,
}: {
  current: DashboardRole;
  allowed: DashboardRole[];
}) {
  if (allowed.length < 2) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" data-testid="dashboard-switcher">
          {DASHBOARDS[current].label}
          <ChevronsUpDownIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Switch dashboard</DropdownMenuLabel>
        {allowed.map((d) => (
          <DropdownMenuItem key={d} asChild>
            <Link href={dashboardPath(d)}>{DASHBOARDS[d].label}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user }: { user: AuthUser }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  async function handleSignOut() {
    try {
      await signOut();
    } finally {
      queryClient.clear();
      router.replace('/login');
      router.refresh();
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Account menu" data-testid="user-menu">
          <Avatar className="size-8">
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
            <AvatarFallback className="bg-secondary text-xs font-semibold text-secondary-foreground">
              {initials(user.name)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="space-y-0.5">
          <span data-testid="user-name" className="block truncate font-semibold text-foreground">
            {user.name}
          </span>
          <span
            data-testid="user-email"
            className="block truncate text-xs font-normal text-muted-foreground"
          >
            {user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <UserIcon aria-hidden /> Your profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void handleSignOut()}>
          <LogOutIcon aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NoAccess({ dashboard, allowed }: { dashboard: DashboardRole; allowed: DashboardRole[] }) {
  const home = allowed[0] ? dashboardPath(allowed[0]) : '/onboarding';
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <ErrorState
        className="max-w-lg"
        title="You don’t have access to this dashboard"
        description={`The ${DASHBOARDS[dashboard].label.toLowerCase()} dashboard needs the ${DASHBOARDS[dashboard].label.toLowerCase()} role. Contact your school administrator if you think this is a mistake.`}
        action={
          <Button asChild>
            <Link href={home}>Go to your dashboard</Link>
          </Button>
        }
      />
    </main>
  );
}
