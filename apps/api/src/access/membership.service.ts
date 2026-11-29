import type { RoleName } from '@dhiyora/types';
import { Injectable } from '@nestjs/common';
import type { RequestContext } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import type { Prisma } from '../generated/prisma/client.js';

export interface GrantRoleInput {
  userId: string;
  schoolId: string;
  role: RoleName;
  actorId: string;
  /** How the role was granted, e.g. `invitation:<id>` or `access-request:<id>`. */
  via: string;
  context?: RequestContext;
}

/**
 * Grants a school role: the UserRole row, the matching teacher/student profile, and an audit entry.
 * Always called inside the caller's transaction so the grant is all-or-nothing.
 */
@Injectable()
export class MembershipService {
  constructor(private readonly audit: AuditService) {}

  async grantRole(tx: Prisma.TransactionClient, input: GrantRoleInput): Promise<void> {
    const role = await tx.role.findUniqueOrThrow({ where: { name: input.role } });
    await tx.userRole.createMany({
      data: [{ userId: input.userId, roleId: role.id, schoolId: input.schoolId }],
      skipDuplicates: true,
    });

    const membership = { userId_schoolId: { userId: input.userId, schoolId: input.schoolId } };
    if (input.role === 'TEACHER') {
      await tx.teacherProfile.upsert({
        where: membership,
        update: {},
        create: { userId: input.userId, schoolId: input.schoolId },
      });
    } else if (input.role === 'STUDENT') {
      await tx.studentProfile.upsert({
        where: membership,
        update: {},
        create: { userId: input.userId, schoolId: input.schoolId },
      });
    }

    await this.audit.record(
      {
        actorId: input.actorId,
        schoolId: input.schoolId,
        action: 'role.grant',
        entityType: 'User',
        entityId: input.userId,
        after: { role: input.role, schoolId: input.schoolId, via: input.via },
        context: input.context,
      },
      tx,
    );
  }
}
