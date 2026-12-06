import type { RoleName } from '../generated/prisma/enums.js';

/**
 * Permission catalogue (Layer 1, plus the Layer 2 live class permissions from Sprint 13). Source of truth for the Role, Permission and RolePermission rows
 * (synchronised by the seed). Enforcement is added in Sprint 4 (roles, permissions and onboarding).
 */
export const PERMISSIONS = {
  // Platform / school administration (Phase 1.5 Admin dashboard)
  'school.manage': 'Create and manage schools',
  'user.manage': 'Manage user accounts',
  'user.suspend': 'Suspend and reactivate user accounts',
  'teacher.manage': 'Manage teachers',
  'student.manage': 'Manage students',
  'class.manage': 'Manage any class in the school',
  'report.view': 'View reports',
  'settings.manage': 'Manage system settings',
  'audit.view': 'View audit logs',

  // Teaching (Phases 1.6–1.10)
  'class.create': 'Create a class',
  'class.update': 'Edit own class details, subjects and class code',
  'enrollment.manage': 'Invite, approve and remove students in own classes',
  'material.manage': 'Upload and manage study materials',
  'assignment.manage': 'Create, publish and manage assignments',
  'submission.grade': 'Review and grade submissions',
  'quiz.manage': 'Create, schedule and publish quizzes',
  'quiz.review': 'Review quiz attempts',
  'attendance.mark': 'Mark and edit attendance',
  'attendance.export': 'Export attendance reports',
  'result.view.class': 'View results for own classes',

  // Learning (Phases 1.6–1.10)
  'class.join': 'Join a class with a class code or invitation',
  'material.view': 'View and download permitted study materials',
  'assignment.submit': 'Submit assignments',
  'quiz.attempt': 'Take quizzes',
  'result.view.own': 'View own results',
  'attendance.view.own': 'View own attendance',

  // Live classes (Layer 2, Sprint 13)
  'live.manage': 'Schedule, start and end live classes of own classes',
  'live.join': 'Join live classes of enrolled classes',

  // Shared
  'class.view': 'View classes the user belongs to',
  'notification.read': 'Read own notifications',
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export const ROLE_DESCRIPTIONS: Record<RoleName, string> = {
  ADMIN: 'Administrator (platform-wide or for one school)',
  TEACHER: 'Teacher',
  STUDENT: 'Student',
};

export const ROLE_PERMISSIONS: Record<RoleName, readonly PermissionKey[]> = {
  ADMIN: [
    'school.manage',
    'user.manage',
    'user.suspend',
    'teacher.manage',
    'student.manage',
    'class.manage',
    'class.view',
    'report.view',
    'settings.manage',
    'audit.view',
    'notification.read',
  ],
  TEACHER: [
    'class.create',
    'class.update',
    'class.view',
    'enrollment.manage',
    'material.manage',
    'assignment.manage',
    'submission.grade',
    'quiz.manage',
    'quiz.review',
    'attendance.mark',
    'attendance.export',
    'result.view.class',
    'live.manage',
    'notification.read',
  ],
  STUDENT: [
    'class.join',
    'class.view',
    'material.view',
    'assignment.submit',
    'quiz.attempt',
    'result.view.own',
    'attendance.view.own',
    'live.join',
    'notification.read',
  ],
};
