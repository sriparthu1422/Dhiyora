import type {
  AdminStudent,
  AdminStudentsResponse,
  AdminUser,
  AdminUsersResponse,
  AttendanceStatus,
  AuthUser,
  RemoveRoleResponse,
  RoleName,
  UserStatusResponse,
} from '@dhiyora/types';
import { ADMIN_PAGE_SIZE, addDays, todayIn } from '@dhiyora/validation';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { can, isPlatformAdmin } from '../access/permissions.js';
import { toDbDate } from '../attendance/attendance-rules.js';
import { AuditService } from '../audit/audit.service.js';
import { DomainEvents } from '../events/domain-events.js';
import type { RequestContext } from '../auth/auth.types.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { accountDecision, addCount, schoolsAdministered, totalsOf } from './admin-rules.js';

const USER_INCLUDE = {
  roles: {
    select: {
      schoolId: true,
      role: { select: { name: true } },
      school: { select: { name: true } },
    },
  },
} satisfies Prisma.UserInclude;

type UserRow = Prisma.UserGetPayload<{ include: typeof USER_INCLUDE }>;

export interface UsersQuery {
  q?: string;
  role?: RoleName;
  status?: 'ACTIVE' | 'SUSPENDED';
  page: number;
}

const NOT_FOUND = 'User not found';

/**
 * Admin dashboard → Users and Students (S11-1 to S11-3). The guard checks the permission in the
 * school; the service checks the rules that depend on the person (S11-2, S11-3).
 */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  // ── Lists ────────────────────────────────────────────────────────────

  /** People with a role in the school; only their roles in this school are shown. */
  async listForSchool(
    actor: AuthUser,
    schoolId: string,
    query: UsersQuery,
  ): Promise<AdminUsersResponse> {
    const where: Prisma.UserWhereInput = {
      roles: {
        some: { schoolId, ...(query.role ? { role: { name: query.role } } : {}) },
      },
      ...filters(query),
    };
    const { rows, total } = await this.page(where, query.page);
    return {
      users: rows.map((u) => this.toAdminUser(actor, u, schoolId)),
      total,
      page: query.page,
      pageSize: ADMIN_PAGE_SIZE,
    };
  }

  /** S11-1: every account, for the platform administrator only. */
  async listAll(actor: AuthUser, query: UsersQuery): Promise<AdminUsersResponse> {
    if (!isPlatformAdmin(actor)) {
      throw new ForbiddenException('Only the platform administrator can list every account');
    }
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { roles: { some: { role: { name: query.role } } } } : {}),
      ...filters(query),
    };
    const { rows, total } = await this.page(where, query.page);
    return {
      users: rows.map((u) => this.toAdminUser(actor, u, null)),
      total,
      page: query.page,
      pageSize: ADMIN_PAGE_SIZE,
    };
  }

  /** Students of the school with their active classes and last 30 days' attendance. */
  async students(
    schoolId: string,
    query: { q?: string; page: number },
  ): Promise<AdminStudentsResponse> {
    const school = await this.prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { timezone: true },
    });
    const to = todayIn(school.timezone);
    const from = addDays(to, -29);
    const where: Prisma.UserWhereInput = {
      roles: { some: { schoolId, role: { name: 'STUDENT' } } },
      ...filters(query),
    };
    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          status: true,
          studentProfiles: { where: { schoolId }, select: { id: true, createdAt: true } },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * ADMIN_PAGE_SIZE,
        take: ADMIN_PAGE_SIZE,
      }),
    ]);
    const profileIds = users.flatMap((u) => u.studentProfiles.map((p) => p.id));
    const [classes, attendance] = await Promise.all([
      this.prisma.enrollment.groupBy({
        by: ['studentId'],
        where: {
          schoolId,
          studentId: { in: profileIds },
          status: 'ACTIVE',
          class: { archivedAt: null },
        },
        _count: { _all: true },
      }),
      this.prisma.attendance.groupBy({
        by: ['studentId', 'status'],
        where: {
          schoolId,
          studentId: { in: profileIds },
          date: { gte: toDbDate(from), lte: toDbDate(to) },
        },
        _count: { _all: true },
      }),
    ]);
    const classCount = new Map(classes.map((c) => [c.studentId, c._count._all]));
    const tallies = new Map<string, Partial<Record<AttendanceStatus, number>>>();
    for (const row of attendance) {
      const tally = tallies.get(row.studentId) ?? {};
      addCount(tally, row.status, row._count._all);
      tallies.set(row.studentId, tally);
    }
    const students: AdminStudent[] = users.map((u) => {
      const profile = u.studentProfiles[0];
      return {
        userId: u.id,
        name: u.name,
        email: u.email,
        status: u.status,
        joinedAt: (profile?.createdAt ?? new Date(0)).toISOString(),
        activeClasses: profile ? (classCount.get(profile.id) ?? 0) : 0,
        attendance: totalsOf(profile ? (tallies.get(profile.id) ?? {}) : {}),
      };
    });
    return {
      students,
      total,
      page: query.page,
      pageSize: ADMIN_PAGE_SIZE,
      attendanceFrom: from,
      attendanceTo: to,
    };
  }

  // ── Suspension (S11-2) ───────────────────────────────────────────────

  async suspend(
    actor: AuthUser,
    userId: string,
    reason: string,
    context: RequestContext,
  ): Promise<UserStatusResponse> {
    const target = await this.authorise(actor, userId);
    if (target.status === 'SUSPENDED') {
      throw new ConflictException('This account is already suspended.');
    }
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: target.id, status: 'ACTIVE' },
        data: { status: 'SUSPENDED', suspendedAt: now },
      });
      if (changed.count === 0) throw new ConflictException('This account is already suspended.');
      // Signed out everywhere at once (the session guard also refuses suspended accounts).
      const sessions = await tx.session.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now },
      });
      for (const schoolId of schoolsOf(target)) {
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId,
            action: 'user.suspend',
            entityType: 'User',
            entityId: target.id,
            before: { status: 'ACTIVE' },
            after: { status: 'SUSPENDED', reason, sessionsEnded: sessions.count },
            context,
          },
          tx,
        );
      }
      return tx.user.findUniqueOrThrow({ where: { id: target.id } });
    });
    // INT-11: a suspended account is disconnected from any live class at once.
    this.events.publish('AccessRevoked', {
      userId: target.id,
      schoolId: null,
      classId: null,
      reason: 'suspended',
    });
    return toStatus(updated);
  }

  async reactivate(
    actor: AuthUser,
    userId: string,
    context: RequestContext,
  ): Promise<UserStatusResponse> {
    const target = await this.authorise(actor, userId);
    if (target.status === 'ACTIVE') throw new ConflictException('This account is already active.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: target.id, status: 'SUSPENDED' },
        data: { status: 'ACTIVE', suspendedAt: null },
      });
      if (changed.count === 0) throw new ConflictException('This account is already active.');
      for (const schoolId of schoolsOf(target)) {
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId,
            action: 'user.reactivate',
            entityType: 'User',
            entityId: target.id,
            before: { status: 'SUSPENDED', suspendedAt: target.suspendedAt?.toISOString() ?? null },
            after: { status: 'ACTIVE' },
            context,
          },
          tx,
        );
      }
      return tx.user.findUniqueOrThrow({ where: { id: target.id } });
    });
    return toStatus(updated);
  }

  // ── Removing a role (S11-3) ──────────────────────────────────────────

  async removeRole(
    actor: AuthUser,
    schoolId: string,
    userId: string,
    role: RoleName,
    context: RequestContext,
  ): Promise<RemoveRoleResponse> {
    const held = await this.prisma.userRole.findFirst({
      where: { userId, schoolId, role: { name: role } },
      select: { id: true },
    });
    if (!held) throw new NotFoundException('This person doesn’t have that role in this school.');
    if (userId === actor.id) {
      throw new ConflictException('You can’t remove your own role. Ask another administrator.');
    }

    const removed = await this.prisma.$transaction(async (tx) => {
      // One removal at a time per school, so two administrators can't remove each other at once.
      await tx.$queryRaw`SELECT id FROM "School" WHERE id = ${schoolId} FOR UPDATE`;
      let endedEnrollments = 0;

      if (role === 'TEACHER') {
        const active = await tx.class.count({
          where: { schoolId, archivedAt: null, teacher: { userId } },
        });
        if (active > 0) {
          throw new ConflictException(
            `This teacher still has ${active} active ${active === 1 ? 'class' : 'classes'}. ` +
              'Archive them first.',
          );
        }
      }
      if (role === 'ADMIN') {
        const others = await tx.userRole.count({
          where: { schoolId, role: { name: 'ADMIN' }, userId: { not: userId } },
        });
        if (others === 0) {
          throw new ConflictException(
            'A school needs at least one administrator. Invite another administrator first.',
          );
        }
      }
      if (role === 'STUDENT') {
        const now = new Date();
        const removed = await tx.enrollment.updateMany({
          where: { schoolId, status: 'ACTIVE', student: { userId } },
          data: { status: 'REMOVED', removedAt: now, decidedById: actor.id },
        });
        const rejected = await tx.enrollment.updateMany({
          where: { schoolId, status: 'PENDING', student: { userId } },
          data: { status: 'REJECTED', decidedAt: now, decidedById: actor.id },
        });
        endedEnrollments = removed.count + rejected.count;
      }

      const deleted = await tx.userRole.deleteMany({ where: { id: held.id } });
      if (deleted.count === 0) {
        throw new NotFoundException('This person doesn’t have that role in this school.');
      }
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId,
          action: 'role.revoke',
          entityType: 'User',
          entityId: userId,
          before: { role, schoolId },
          after: { role: null, endedEnrollments },
          context,
        },
        tx,
      );
      return { role, endedEnrollments };
    });
    // A student or teacher who loses their role is disconnected from the school's live classes.
    if (role !== 'ADMIN') {
      this.events.publish('AccessRevoked', {
        userId,
        schoolId,
        classId: null,
        reason: 'role-removed',
      });
    }
    return removed;
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  /**
   * The account, if the actor may see it (S11-1) and suspend or reactivate it (S11-2). Someone
   * outside the actor's schools is "not found".
   */
  private async authorise(actor: AuthUser, userId: string): Promise<UserRow> {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: USER_INCLUDE,
    });
    const scope = schoolsAdministered(actor, 'user.suspend');
    const visible =
      target &&
      (scope === 'all' ||
        target.roles.some((r) => r.schoolId !== null && scope.includes(r.schoolId)));
    if (!target || !visible) throw new NotFoundException(NOT_FOUND);

    const decision = accountDecision(actor, { id: target.id, roles: rolesOf(target) });
    if (!decision.allowed) {
      if (decision.reason === 'self') {
        throw new ConflictException('You can’t suspend or reactivate your own account.');
      }
      if (decision.reason === 'platform-admin') {
        throw new ForbiddenException('A platform administrator can’t be suspended here.');
      }
      throw new ForbiddenException(
        'This person also belongs to another school. Remove them from your school instead.',
      );
    }
    return target;
  }

  private async page(where: Prisma.UserWhereInput, page: number) {
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: USER_INCLUDE,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * ADMIN_PAGE_SIZE,
        take: ADMIN_PAGE_SIZE,
      }),
    ]);
    return { total, rows };
  }

  /** On a school's list (`schoolId`), only roles there are shown and may be removed. */
  private toAdminUser(actor: AuthUser, u: UserRow, schoolId: string | null): AdminUser {
    const roles = rolesOf(u);
    const decision = accountDecision(actor, { id: u.id, roles });
    const shown = u.roles.filter((r) => schoolId === null || r.schoolId === schoolId);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      avatarUrl: u.avatarUrl,
      status: u.status,
      suspendedAt: u.suspendedAt?.toISOString() ?? null,
      createdAt: u.createdAt.toISOString(),
      roles: shown.map((r) => ({
        role: r.role.name,
        schoolId: r.schoolId,
        schoolName: r.school?.name ?? null,
      })),
      actions: {
        suspend: decision.allowed && u.status === 'ACTIVE',
        reactivate: decision.allowed && u.status === 'SUSPENDED',
        remove:
          schoolId !== null && u.id !== actor.id && can(actor, 'user.manage', schoolId)
            ? shown.map((r) => r.role.name)
            : [],
      },
    };
  }
}

function filters(query: { q?: string; status?: 'ACTIVE' | 'SUSPENDED' }): Prisma.UserWhereInput {
  return {
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: 'insensitive' } },
            { email: { contains: query.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

function rolesOf(u: UserRow) {
  return u.roles.map((r) => ({ role: r.role.name, schoolId: r.schoolId }));
}

/** One audit entry per school the person belongs to, so each school's administrators see it. */
function schoolsOf(u: UserRow): (string | null)[] {
  const ids = [...new Set(u.roles.map((r) => r.schoolId).filter((id) => id !== null))];
  return ids.length > 0 ? ids : [null];
}

function toStatus(u: { id: string; status: 'ACTIVE' | 'SUSPENDED'; suspendedAt: Date | null }) {
  return { id: u.id, status: u.status, suspendedAt: u.suspendedAt?.toISOString() ?? null };
}
