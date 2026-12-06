import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccessModule } from './access/access.module.js';
import { AdminModule } from './admin/admin.module.js';
import { PermissionsGuard } from './access/permissions.guard.js';
import { AccessRequestsModule } from './access-requests/access-requests.module.js';
import { AttendanceModule } from './attendance/attendance.module.js';
import { AssignmentsModule } from './assignments/assignments.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ClassesModule } from './classes/classes.module.js';
import { CsrfGuard } from './auth/csrf.guard.js';
import { SessionGuard } from './auth/session.guard.js';
import {
  ACCOUNT_THROTTLER,
  AccountThrottlerGuard,
  ADDRESS_THROTTLER,
  AddressThrottlerGuard,
} from './common/rate-limits.js';
import { type Env, validateEnv } from './config/env.js';
import { EventsModule } from './events/domain-events.js';
import { HealthModule } from './health/health.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { JobsModule } from './jobs/jobs.service.js';
import { MaterialsModule } from './materials/materials.module.js';
import { LiveModule } from './live/live.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { SchoolsModule } from './schools/schools.module.js';
import { StorageModule } from './storage/storage.module.js';
import { QuizzesModule } from './quizzes/quizzes.module.js';
import { ResultsModule } from './results/results.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Repository-root .env (apps run with apps/api as the working directory).
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    // Per address: the general limit for every route, and sign-in (see AuthController). Per account:
    // only routes that declare @AccountRateLimit (ADR 0015); the limit here is never used.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => [
        {
          name: ADDRESS_THROTTLER,
          ttl: 60_000,
          limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }),
        },
        { name: ACCOUNT_THROTTLER, ttl: 60_000, limit: Number.MAX_SAFE_INTEGER },
      ],
    }),
    PrismaModule,
    AuditModule,
    EventsModule,
    JobsModule,
    StorageModule,
    AuthModule,
    AccessModule,
    HealthModule,
    ProfileModule,
    InvitationsModule,
    AccessRequestsModule,
    SchoolsModule,
    ClassesModule,
    MaterialsModule,
    AssignmentsModule,
    QuizzesModule,
    ResultsModule,
    AttendanceModule,
    NotificationsModule,
    LiveModule,
    AdminModule,
  ],
  providers: [
    // Global guards run in this order: per-address limits → CSRF → session → per-account limits
    // → permissions.
    { provide: APP_GUARD, useClass: AddressThrottlerGuard },
    { provide: APP_GUARD, useExisting: CsrfGuard },
    { provide: APP_GUARD, useExisting: SessionGuard },
    { provide: APP_GUARD, useClass: AccountThrottlerGuard },
    { provide: APP_GUARD, useExisting: PermissionsGuard },
  ],
})
export class AppModule {}
