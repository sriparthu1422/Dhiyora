import type {
  AuthUser,
  SchoolSettings,
  SchoolSettingsResponse,
  UpdateSchoolSettingsRequest,
} from '@dhiyora/types';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import type { School } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Editable = keyof UpdateSchoolSettingsRequest;
const EDITABLE: Editable[] = ['name', 'timezone', 'defaultJoinRequiresApproval'];

/**
 * S11-5: a school's settings. Administrators change the name, time zone and the default for
 * "approve students before they join"; the code and status are read-only. Every change is audited
 * with its old and new values; saving without a change records nothing.
 */
@Injectable()
export class SchoolSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(schoolId: string): Promise<SchoolSettingsResponse> {
    const school = await this.prisma.school.findUniqueOrThrow({ where: { id: schoolId } });
    return { settings: toSettings(school) };
  }

  async update(
    actor: AuthUser,
    schoolId: string,
    input: UpdateSchoolSettingsRequest,
    context: RequestContext,
  ): Promise<SchoolSettingsResponse> {
    const school = await this.prisma.$transaction(async (tx) => {
      const current = await tx.school.findUniqueOrThrow({ where: { id: schoolId } });
      const changed = EDITABLE.filter(
        (key) => input[key] !== undefined && input[key] !== current[key],
      );
      if (changed.length === 0) return current;
      const updated = await tx.school.update({
        where: { id: schoolId },
        data: Object.fromEntries(changed.map((key) => [key, input[key]])),
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId,
          action: 'school.settings.update',
          entityType: 'School',
          entityId: schoolId,
          before: Object.fromEntries(changed.map((key) => [key, current[key]])),
          after: Object.fromEntries(changed.map((key) => [key, updated[key]])),
          context,
        },
        tx,
      );
      return updated;
    });
    return { settings: toSettings(school) };
  }
}

function toSettings(school: School): SchoolSettings {
  return {
    id: school.id,
    name: school.name,
    code: school.code,
    status: school.status,
    timezone: school.timezone,
    defaultJoinRequiresApproval: school.defaultJoinRequiresApproval,
    updatedAt: school.updatedAt.toISOString(),
  };
}
