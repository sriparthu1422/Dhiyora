import { Module } from '@nestjs/common';
import { QuizzesModule } from '../quizzes/quizzes.module.js';
import {
  AdminUsersController,
  AuditLogController,
  ReportsController,
  SchoolSettingsController,
} from './admin.controller.js';
import { AdminUsersService } from './admin-users.service.js';
import { AuditLogService } from './audit-log.service.js';
import { ReportsService } from './reports.service.js';
import { SchoolSettingsService } from './school-settings.service.js';

/** Admin dashboard: users, students, reports, settings and the audit log (Sprint 11). */
@Module({
  imports: [QuizzesModule],
  controllers: [
    AdminUsersController,
    ReportsController,
    SchoolSettingsController,
    AuditLogController,
  ],
  providers: [AdminUsersService, AuditLogService, ReportsService, SchoolSettingsService],
})
export class AdminModule {}
