import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { can } from './permissions.js';
import {
  REQUIRED_PERMISSION_KEY,
  type RequiredPermission,
} from './require-permission.decorator.js';

/**
 * Global guard (runs after the SessionGuard): enforces @RequirePermission on the server.
 * Hiding a button in the web app is never relied on.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<RequiredPermission | undefined>(
      REQUIRED_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const user = req.auth?.user;
    const schoolId = required.schoolParam ? req.params[required.schoolParam] : undefined;
    if (!user || (required.schoolParam && typeof schoolId !== 'string')) {
      throw new ForbiddenException('You do not have permission to do this');
    }
    if (!can(user, required.permission, schoolId as string | undefined)) {
      throw new ForbiddenException('You do not have permission to do this');
    }
    return true;
  }
}
