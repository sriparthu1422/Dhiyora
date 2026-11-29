import type { AuthUser, AuthUserRole } from '@dhiyora/types';
import { type PermissionKey, ROLE_PERMISSIONS } from '../database/permission-catalogue.js';

/**
 * Permission resolution (pure functions, no database access). The permission catalogue is the
 * source of truth; the seed mirrors it into the Role/Permission tables.
 *
 * - A role with a `schoolId` grants its permissions in that school only.
 * - The platform administrator (ADMIN with no school) holds the ADMIN permissions in every school.
 * - Suspended users hold no permissions.
 */

export function isPlatformAdmin(user: Pick<AuthUser, 'roles'>): boolean {
  return user.roles.some((r) => r.role === 'ADMIN' && r.schoolId === null);
}

function roleGrants(role: AuthUserRole, permission: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role.role].includes(permission);
}

/**
 * Whether the user holds `permission`. With `schoolId`, only roles in that school count (plus the
 * platform administrator); without it, a role in any school counts.
 */
export function can(
  user: Pick<AuthUser, 'roles' | 'status'>,
  permission: PermissionKey,
  schoolId?: string,
): boolean {
  if (user.status !== 'ACTIVE') return false;
  return user.roles.some((role) => {
    if (!roleGrants(role, permission)) return false;
    if (role.schoolId === null) return role.role === 'ADMIN';
    return schoolId === undefined || role.schoolId === schoolId;
  });
}

/** Effective permissions for a set of roles (deduplicated, sorted). */
export function permissionsOf(roles: AuthUserRole[]): PermissionKey[] {
  return [...new Set(roles.flatMap((r) => ROLE_PERMISSIONS[r.role]))].sort();
}

/** Whether the user holds `role` in the school (school-scoped roles only). */
export function hasSchoolRole(
  user: Pick<AuthUser, 'roles'>,
  role: AuthUserRole['role'],
  schoolId: string,
): boolean {
  return user.roles.some((r) => r.role === role && r.schoolId === schoolId);
}
