import type { RoleName } from '@dhiyora/types';

/** Display helpers for the admin dashboard (Sprint 11). */

export const ROLE_NAME: Record<RoleName, string> = {
  ADMIN: 'Administrator',
  TEACHER: 'Teacher',
  STUDENT: 'Student',
};

const ACTION_TEXT: Record<string, string> = {
  'user.suspend': 'Suspended an account',
  'user.reactivate': 'Reactivated an account',
  'role.grant': 'Gave a role',
  'role.revoke': 'Removed a role',
  'school.create': 'Created the school',
  'school.settings.update': 'Changed school settings',
  'invitation.create': 'Sent an invitation',
  'invitation.accept': 'Accepted an invitation',
  'invitation.decline': 'Declined an invitation',
  'invitation.revoke': 'Cancelled an invitation',
  'access_request.create': 'Asked for teacher access',
  'access_request.approve': 'Approved teacher access',
  'access_request.reject': 'Declined teacher access',
  'class.create': 'Created a class',
  'class.update': 'Changed a class',
  'class.archive': 'Archived a class',
  'class.restore': 'Restored a class',
  'class.code.rotate': 'Changed a class code',
  'enrollment.join': 'Joined a class',
  'enrollment.request': 'Asked to join a class',
  'enrollment.approve': 'Approved a join request',
  'enrollment.reject': 'Declined a join request',
  'enrollment.remove': 'Removed a student from a class',
  'attendance.mark': 'Took attendance',
  'attendance.update': 'Changed attendance',
  'attendance.export': 'Downloaded class attendance',
  'attendance.report.export': 'Downloaded the attendance report',
  'results.export': 'Downloaded class results',
  'results.report.export': 'Downloaded the results report',
};

/** "Suspended an account", or the action name itself when there is no description. */
export function actionText(action: string): string {
  return ACTION_TEXT[action] ?? action;
}

/** "Page 2 of 5" maths: how many pages a list has (at least one). */
export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** A value from an audit entry (`before` / `after`) as readable text. */
export function auditValueText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  return JSON.stringify(value, null, 2);
}
