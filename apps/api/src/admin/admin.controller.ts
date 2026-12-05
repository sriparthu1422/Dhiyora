import type {
  AdminStudentsResponse,
  AdminUsersResponse,
  AttendanceReportResponse,
  AuditLogResponse,
  RemoveRoleRequest,
  RemoveRoleResponse,
  ResultsReportResponse,
  SchoolOverviewResponse,
  SchoolSettingsResponse,
  SuspendUserRequest,
  UpdateSchoolSettingsRequest,
  UserStatusResponse,
} from '@dhiyora/types';
import {
  adminStudentsQuerySchema,
  adminUsersQuerySchema,
  attendanceRangeSchema,
  auditLogQuerySchema,
  removeRoleSchema,
  suspendUserSchema,
  updateSchoolSettingsSchema,
} from '@dhiyora/validation';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { RequirePermission } from '../access/require-permission.decorator.js';
import { EXPORT_RATE_LIMIT } from '../attendance/attendance.controller.js';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AdminUsersService } from './admin-users.service.js';
import { AuditLogService } from './audit-log.service.js';
import { sendCsv } from './csv-response.js';
import { ReportsService } from './reports.service.js';
import { SchoolSettingsService } from './school-settings.service.js';

/** Suspending, reactivating and removing roles. */
export const ACCOUNT_RATE_LIMIT = { limit: 30, ttl: 60_000 };

type UsersQuery = z.infer<typeof adminUsersQuerySchema>;
type StudentsQuery = z.infer<typeof adminStudentsQuerySchema>;
type Range = z.infer<typeof attendanceRangeSchema>;
type AuditQuery = z.infer<typeof auditLogQuerySchema>;

/** Admin dashboard → Users and Students (S11-1 to S11-3). */
@Controller()
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get('schools/:schoolId/users')
  @RequirePermission('user.manage', { schoolParam: 'schoolId' })
  listForSchool(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Query(new ZodValidationPipe(adminUsersQuerySchema)) query: UsersQuery,
  ): Promise<AdminUsersResponse> {
    return this.users.listForSchool(auth.user, schoolId, query);
  }

  /** Every account (platform administrator only, checked in the service). */
  @Get('users')
  @RequirePermission('user.manage')
  listAll(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(adminUsersQuerySchema)) query: UsersQuery,
  ): Promise<AdminUsersResponse> {
    return this.users.listAll(auth.user, query);
  }

  @Post('users/:userId/suspend')
  @HttpCode(200)
  @RequirePermission('user.suspend')
  @Throttle({ default: ACCOUNT_RATE_LIMIT })
  suspend(
    @CurrentAuth() auth: AuthContext,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(suspendUserSchema)) body: SuspendUserRequest,
    @Req() req: Request,
  ): Promise<UserStatusResponse> {
    return this.users.suspend(auth.user, userId, body.reason, requestContext(req));
  }

  @Post('users/:userId/reactivate')
  @HttpCode(200)
  @RequirePermission('user.suspend')
  @Throttle({ default: ACCOUNT_RATE_LIMIT })
  reactivate(
    @CurrentAuth() auth: AuthContext,
    @Param('userId') userId: string,
    @Req() req: Request,
  ): Promise<UserStatusResponse> {
    return this.users.reactivate(auth.user, userId, requestContext(req));
  }

  @Post('schools/:schoolId/users/:userId/remove-role')
  @HttpCode(200)
  @RequirePermission('user.manage', { schoolParam: 'schoolId' })
  @Throttle({ default: ACCOUNT_RATE_LIMIT })
  removeRole(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(removeRoleSchema)) body: RemoveRoleRequest,
    @Req() req: Request,
  ): Promise<RemoveRoleResponse> {
    return this.users.removeRole(auth.user, schoolId, userId, body.role, requestContext(req));
  }

  @Get('schools/:schoolId/students')
  @RequirePermission('student.manage', { schoolParam: 'schoolId' })
  students(
    @Param('schoolId') schoolId: string,
    @Query(new ZodValidationPipe(adminStudentsQuerySchema)) query: StudentsQuery,
  ): Promise<AdminStudentsResponse> {
    return this.users.students(schoolId, query);
  }
}

/** Admin overview (S11-7) and school reports (S11-4). */
@Controller('schools/:schoolId')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('overview')
  @RequirePermission('report.view', { schoolParam: 'schoolId' })
  overview(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
  ): Promise<SchoolOverviewResponse> {
    return this.reports.overview(auth.user, schoolId);
  }

  @Get('reports/attendance')
  @RequirePermission('report.view', { schoolParam: 'schoolId' })
  attendance(
    @Param('schoolId') schoolId: string,
    @Query(new ZodValidationPipe(attendanceRangeSchema)) range: Range,
  ): Promise<AttendanceReportResponse> {
    return this.reports.attendance(schoolId, range.from, range.to);
  }

  @Get('reports/attendance/export')
  @RequirePermission('report.view', { schoolParam: 'schoolId' })
  @Throttle({ default: EXPORT_RATE_LIMIT })
  async exportAttendance(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Query(new ZodValidationPipe(attendanceRangeSchema)) range: Range,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const file = await this.reports.exportAttendance(
      auth.user,
      schoolId,
      range.from,
      range.to,
      requestContext(req),
    );
    return sendCsv(res, file);
  }

  @Get('reports/results')
  @RequirePermission('report.view', { schoolParam: 'schoolId' })
  results(
    @Param('schoolId') schoolId: string,
    @Query(new ZodValidationPipe(attendanceRangeSchema)) range: Range,
  ): Promise<ResultsReportResponse> {
    return this.reports.results(schoolId, range.from, range.to);
  }

  @Get('reports/results/export')
  @RequirePermission('report.view', { schoolParam: 'schoolId' })
  @Throttle({ default: EXPORT_RATE_LIMIT })
  async exportResults(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Query(new ZodValidationPipe(attendanceRangeSchema)) range: Range,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const file = await this.reports.exportResults(
      auth.user,
      schoolId,
      range.from,
      range.to,
      requestContext(req),
    );
    return sendCsv(res, file);
  }
}

/** School settings (S11-5). */
@Controller('schools/:schoolId/settings')
export class SchoolSettingsController {
  constructor(private readonly settings: SchoolSettingsService) {}

  @Get()
  @RequirePermission('settings.manage', { schoolParam: 'schoolId' })
  get(@Param('schoolId') schoolId: string): Promise<SchoolSettingsResponse> {
    return this.settings.get(schoolId);
  }

  @Patch()
  @RequirePermission('settings.manage', { schoolParam: 'schoolId' })
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Body(new ZodValidationPipe(updateSchoolSettingsSchema)) body: UpdateSchoolSettingsRequest,
    @Req() req: Request,
  ): Promise<SchoolSettingsResponse> {
    return this.settings.update(auth.user, schoolId, body, requestContext(req));
  }
}

/** The audit log (S11-6), read-only. */
@Controller('audit-logs')
export class AuditLogController {
  constructor(private readonly auditLog: AuditLogService) {}

  @Get()
  @RequirePermission('audit.view')
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(auditLogQuerySchema)) query: AuditQuery,
  ): Promise<AuditLogResponse> {
    return this.auditLog.list(auth.user, query);
  }
}
