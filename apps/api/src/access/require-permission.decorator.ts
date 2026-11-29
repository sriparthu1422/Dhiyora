import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '../database/permission-catalogue.js';

export const REQUIRED_PERMISSION_KEY = 'dhiyora:requiredPermission';

export interface RequiredPermission {
  permission: PermissionKey;
  /** Route parameter holding the school ID the permission must apply to (e.g. `schoolId`). */
  schoolParam?: string;
}

/**
 * Requires a permission for the route, checked on the server by the PermissionsGuard.
 * With `schoolParam`, the user must hold the permission in that school.
 */
export const RequirePermission = (
  permission: PermissionKey,
  options: { schoolParam?: string } = {},
) => SetMetadata(REQUIRED_PERMISSION_KEY, { permission, ...options } satisfies RequiredPermission);
