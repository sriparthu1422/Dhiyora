import type { AuditEntry, AuditLogResponse, AuthUser } from '@dhiyora/types';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { periodIn, schoolsAdministered } from './admin-rules.js';

export const AUDIT_ENTRY_INCLUDE = {
  actor: { select: { id: true, name: true, email: true } },
  school: { select: { id: true, name: true } },
} satisfies Prisma.AuditLogInclude;

type AuditRow = Prisma.AuditLogGetPayload<{ include: typeof AUDIT_ENTRY_INCLUDE }>;

export interface AuditQuery {
  schoolId?: string;
  action?: string;
  actor?: string;
  from?: string;
  to?: string;
  before?: string;
  limit: number;
}

/**
 * S11-6: the audit log, read-only. School administrators read their schools' entries; the platform
 * administrator reads everything, including platform-wide entries (no school). Entries are never
 * changed or deleted through the API.
 */
@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, query: AuditQuery): Promise<AuditLogResponse> {
    const scope = schoolsAdministered(actor, 'audit.view');
    if (query.schoolId && scope !== 'all' && !scope.includes(query.schoolId)) {
      throw new ForbiddenException('You do not have permission to do this');
    }
    const schoolFilter: Prisma.AuditLogWhereInput = query.schoolId
      ? { schoolId: query.schoolId }
      : scope === 'all'
        ? {}
        : { schoolId: { in: scope } };

    // Dates are days in the school's time zone; across schools, in UTC.
    const timezone = query.schoolId
      ? (
          await this.prisma.school.findUnique({
            where: { id: query.schoolId },
            select: { timezone: true },
          })
        )?.timezone
      : 'UTC';
    if (!timezone) throw new NotFoundException('School not found');
    const created: Prisma.DateTimeFilter = {};
    if (query.from) created.gte = periodIn(query.from, query.from, timezone).gte;
    if (query.to) created.lt = periodIn(query.to, query.to, timezone).lt;

    const where: Prisma.AuditLogWhereInput = {
      ...schoolFilter,
      ...(query.action ? { action: { startsWith: query.action } } : {}),
      ...(query.actor
        ? {
            actor: {
              OR: [
                { name: { contains: query.actor, mode: 'insensitive' } },
                { email: { contains: query.actor, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
      ...(query.from || query.to ? { createdAt: created } : {}),
    };

    let cursor: { createdAt: Date; id: string } | null = null;
    if (query.before) {
      cursor = await this.prisma.auditLog.findFirst({
        where: { ...schoolFilter, id: query.before },
        select: { createdAt: true, id: true },
      });
      if (!cursor) throw new NotFoundException('Audit entry not found');
    }
    const rows = await this.prisma.auditLog.findMany({
      where: cursor
        ? {
            AND: [
              where,
              {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              },
            ],
          }
        : where,
      include: AUDIT_ENTRY_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    return {
      entries: page.map(toAuditEntry),
      nextCursor: rows.length > query.limit ? page[page.length - 1]!.id : null,
    };
  }

  /** The latest entries of one school (admin overview, S11-7). */
  async latest(schoolId: string, count: number): Promise<AuditEntry[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { schoolId },
      include: AUDIT_ENTRY_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: count,
    });
    return rows.map(toAuditEntry);
  }
}

export function toAuditEntry(row: AuditRow): AuditEntry {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    actor: row.actor,
    school: row.school,
    before: row.before ?? null,
    after: row.after ?? null,
    ipAddress: row.ipAddress,
  };
}
