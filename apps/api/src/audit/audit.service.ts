import { Injectable } from '@nestjs/common';
import type { RequestContext } from '../auth/auth.types.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEntry {
  actorId: string | null;
  schoolId?: string | null;
  /** Dotted action name, e.g. `role.grant`, `invitation.accept`. */
  action: string;
  entityType: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  context?: RequestContext;
}

type AuditClient = Pick<Prisma.TransactionClient, 'auditLog'>;

/** Records important activity (sensitive administrative changes) in the AuditLog table. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pass the transaction client to record the entry atomically with the change it describes. */
  async record(entry: AuditEntry, client: AuditClient = this.prisma): Promise<void> {
    await client.auditLog.create({
      data: {
        actorId: entry.actorId,
        schoolId: entry.schoolId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: entry.before,
        after: entry.after,
        ipAddress: entry.context?.ipAddress ?? null,
        userAgent: entry.context?.userAgent?.slice(0, 512) ?? null,
      },
    });
  }
}
