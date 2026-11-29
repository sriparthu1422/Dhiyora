import type { RoleName } from '@dhiyora/types';
import {
  BarChart3Icon,
  BookOpenIcon,
  BuildingIcon,
  CalendarCheckIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  FileTextIcon,
  FolderOpenIcon,
  GraduationCapIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  NotebookTabsIcon,
  PlayCircleIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldCheckIcon,
  UserCogIcon,
  UsersIcon,
  VideoIcon,
} from 'lucide-react';

export type DashboardRole = 'teacher' | 'student' | 'admin';

export interface DashboardSection {
  /** URL segment after the dashboard root; '' is the overview. */
  slug: string;
  title: string;
  description: string;
  icon: LucideIcon;
  /** When the section becomes functional (null = available now). */
  availableIn: string | null;
}

export interface DashboardConfig {
  role: DashboardRole;
  /** Role a user must hold (in any school, or platform-wide for ADMIN) to open this dashboard. */
  requiredRole: RoleName;
  label: string;
  sections: DashboardSection[];
}

/** Dashboard features from the implementation plan, Phase 1.5. */
export const DASHBOARDS: Record<DashboardRole, DashboardConfig> = {
  teacher: {
    role: 'teacher',
    requiredRole: 'TEACHER',
    label: 'Teacher',
    sections: [
      {
        slug: '',
        title: 'Overview',
        description: 'Overview and statistics for your classes.',
        icon: LayoutDashboardIcon,
        availableIn: null,
      },
      {
        slug: 'classes',
        title: 'My classes',
        description: 'Create classes, share class codes and manage enrollment.',
        icon: GraduationCapIcon,
        availableIn: 'Sprint 6',
      },
      {
        slug: 'students',
        title: 'Students',
        description: 'Students enrolled in your classes.',
        icon: UsersIcon,
        availableIn: 'Sprint 6',
      },
      {
        slug: 'assignments',
        title: 'Assignments',
        description: 'Create, publish and grade assignments.',
        icon: ClipboardListIcon,
        availableIn: 'Sprint 8',
      },
      {
        slug: 'quizzes',
        title: 'Quizzes',
        description: 'Create, schedule and review quizzes.',
        icon: ClipboardCheckIcon,
        availableIn: 'Sprint 9',
      },
      {
        slug: 'attendance',
        title: 'Attendance',
        description: 'Mark attendance and export reports.',
        icon: CalendarCheckIcon,
        availableIn: 'Sprint 10',
      },
      {
        slug: 'materials',
        title: 'Study materials',
        description: 'Upload and share study materials.',
        icon: FolderOpenIcon,
        availableIn: 'Sprint 7',
      },
      {
        slug: 'results',
        title: 'Results',
        description: 'Results for your classes.',
        icon: BarChart3Icon,
        availableIn: 'Sprints 8–9',
      },
      {
        slug: 'live-classes',
        title: 'Live class schedule',
        description: 'Schedule and run live classes.',
        icon: VideoIcon,
        availableIn: 'Layer 2 (Dhiyora Classroom)',
      },
    ],
  },
  student: {
    role: 'student',
    requiredRole: 'STUDENT',
    label: 'Student',
    sections: [
      {
        slug: '',
        title: 'Overview',
        description: 'Your classes and what is due.',
        icon: LayoutDashboardIcon,
        availableIn: null,
      },
      {
        slug: 'classes',
        title: 'My classes',
        description: 'Classes you have joined.',
        icon: GraduationCapIcon,
        availableIn: 'Sprint 6',
      },
      {
        slug: 'subjects',
        title: 'My subjects',
        description: 'Subjects in your classes.',
        icon: NotebookTabsIcon,
        availableIn: 'Sprint 6',
      },
      {
        slug: 'materials',
        title: 'Study materials',
        description: 'Materials shared by your teachers.',
        icon: FolderOpenIcon,
        availableIn: 'Sprint 7',
      },
      {
        slug: 'assignments',
        title: 'Assignments',
        description: 'View and submit assignments.',
        icon: ClipboardListIcon,
        availableIn: 'Sprint 8',
      },
      {
        slug: 'quizzes',
        title: 'Quizzes',
        description: 'Take quizzes and see your scores.',
        icon: ClipboardCheckIcon,
        availableIn: 'Sprint 9',
      },
      {
        slug: 'results',
        title: 'Results',
        description: 'Your grades and feedback.',
        icon: BarChart3Icon,
        availableIn: 'Sprints 8–9',
      },
      {
        slug: 'attendance',
        title: 'Attendance',
        description: 'Your attendance history.',
        icon: CalendarCheckIcon,
        availableIn: 'Sprint 10',
      },
      {
        slug: 'live-classes',
        title: 'Upcoming live classes',
        description: 'Join live classes.',
        icon: VideoIcon,
        availableIn: 'Layer 2 (Dhiyora Classroom)',
      },
      {
        slug: 'recordings',
        title: 'Class recordings',
        description: 'Watch recordings of past classes.',
        icon: PlayCircleIcon,
        availableIn: 'Layer 2 (Dhiyora Classroom)',
      },
    ],
  },
  admin: {
    role: 'admin',
    requiredRole: 'ADMIN',
    label: 'Administrator',
    sections: [
      {
        slug: '',
        title: 'Overview',
        description: 'Your school administration at a glance.',
        icon: LayoutDashboardIcon,
        availableIn: null,
      },
      {
        slug: 'users',
        title: 'User management',
        description: 'All user accounts, suspension and reactivation.',
        icon: UserCogIcon,
        availableIn: 'Sprint 11',
      },
      {
        slug: 'teachers',
        title: 'Teacher management',
        description: 'Invite teachers and review access requests.',
        icon: UsersIcon,
        availableIn: 'Sprint 6',
      },
      {
        slug: 'students',
        title: 'Student management',
        description: 'Students in your schools.',
        icon: GraduationCapIcon,
        availableIn: 'Sprint 11',
      },
      {
        slug: 'schools',
        title: 'School management',
        description: 'Create and manage schools.',
        icon: BuildingIcon,
        availableIn: 'Sprint 6',
      },
      {
        slug: 'classes',
        title: 'Class management',
        description: 'All classes in your schools.',
        icon: BookOpenIcon,
        availableIn: 'Sprint 6',
      },
      {
        slug: 'reports',
        title: 'Reports',
        description: 'Attendance and results reports.',
        icon: FileTextIcon,
        availableIn: 'Sprint 11',
      },
      {
        slug: 'settings',
        title: 'System settings',
        description: 'School details and enrollment defaults.',
        icon: SettingsIcon,
        availableIn: 'Sprint 11',
      },
      {
        slug: 'audit-logs',
        title: 'Audit logs',
        description: 'History of sensitive administrative changes.',
        icon: ScrollTextIcon,
        availableIn: 'Sprint 11',
      },
    ],
  },
};

/** Dashboards the user may open, in priority order (administrator first). */
export function dashboardsFor(roles: { role: RoleName }[]): DashboardRole[] {
  const order: DashboardRole[] = ['admin', 'teacher', 'student'];
  return order.filter((d) => roles.some((r) => r.role === DASHBOARDS[d].requiredRole));
}

export function dashboardPath(role: DashboardRole, slug = ''): string {
  return slug ? `/${role}/${slug}` : `/${role}`;
}

export const PLATFORM_ICON = ShieldCheckIcon;
