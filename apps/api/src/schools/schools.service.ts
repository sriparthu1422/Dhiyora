import type { AuthUser, CreateSchoolRequest, SchoolSummary, SchoolTeacher } from '@dhiyora/types';
import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { can, isPlatformAdmin } from '../access/permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { Prisma, type School } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Counts = SchoolSummary['counts'];

/** Schools (tenants). Owner decision S6-1: only the platform administrator creates schools. */
@Injectable()
export class SchoolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** SCH-01: the platform administrator creates a school. */
  async create(
    actor: AuthUser,
    input: CreateSchoolRequest,
    context: RequestContext,
  ): Promise<SchoolSummary> {
    if (actor.status !== 'ACTIVE' || !isPlatformAdmin(actor)) {
      throw new ForbiddenException('Only the platform administrator can create schools');
    }
    try {
      const school = await this.prisma.$transaction(async (tx) => {
        const created = await tx.school.create({ data: { name: input.name, code: input.code } });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: created.id,
            action: 'school.create',
            entityType: 'School',
            entityId: created.id,
            after: { name: created.name, code: created.code },
            context,
          },
          tx,
        );
        return created;
      });
      return toSummary(school, { teachers: 0, students: 0, classes: 0 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Another school already uses this code');
      }
      throw error;
    }
  }

  /** Every school for the platform administrator; otherwise the schools the user administers. */
  async listForAdmin(actor: AuthUser): Promise<SchoolSummary[]> {
    if (actor.status !== 'ACTIVE') return [];
    const where: Prisma.SchoolWhereInput = isPlatformAdmin(actor)
      ? {}
      : {
          id: {
            in: actor.roles
              .filter((r) => r.role === 'ADMIN' && r.schoolId !== null)
              .map((r) => r.schoolId as string)
              .filter((schoolId) => can(actor, 'school.manage', schoolId)),
          },
        };
    const schools = await this.prisma.school.findMany({
      where,
      orderBy: { name: 'asc' },
      take: 500,
    });
    const counts = await this.counts(schools.map((s) => s.id));
    return schools.map((s) => toSummary(s, counts.get(s.id)));
  }

  /** Teachers of a school, for its administrators. */
  async listTeachers(schoolId: string): Promise<SchoolTeacher[]> {
    const teachers = await this.prisma.teacherProfile.findMany({
      where: {
        schoolId,
        // Only people who currently hold the TEACHER role in this school.
        user: { roles: { some: { schoolId, role: { name: 'TEACHER' } } } },
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        _count: { select: { classes: { where: { archivedAt: null } } } },
      },
      orderBy: { user: { name: 'asc' } },
      take: 500,
    });
    return teachers.map((t) => ({
      userId: t.user.id,
      name: t.user.name,
      email: t.user.email,
      title: t.title,
      classCount: t._count.classes,
      joinedAt: t.createdAt.toISOString(),
    }));
  }

  /**
   * Teachers and students are counted by role, so a student whose join request is still pending
   * (who has a student profile but no role yet) is not counted. Archived classes are not counted.
   */
  private async counts(schoolIds: string[]): Promise<Map<string, Counts>> {
    const result = new Map<string, Counts>(
      schoolIds.map((id) => [id, { teachers: 0, students: 0, classes: 0 }]),
    );
    if (schoolIds.length === 0) return result;
    const [roles, roleRows, classes] = await Promise.all([
      this.prisma.role.findMany({ where: { name: { in: ['TEACHER', 'STUDENT'] } } }),
      this.prisma.userRole.groupBy({
        by: ['schoolId', 'roleId'],
        where: { schoolId: { in: schoolIds } },
        _count: { _all: true },
      }),
      this.prisma.class.groupBy({
        by: ['schoolId'],
        where: { schoolId: { in: schoolIds }, archivedAt: null },
        _count: { _all: true },
      }),
    ]);
    const roleName = new Map(roles.map((r) => [r.id, r.name]));
    for (const row of roleRows) {
      const entry = row.schoolId ? result.get(row.schoolId) : undefined;
      const name = roleName.get(row.roleId);
      if (!entry || !name) continue;
      if (name === 'TEACHER') entry.teachers = row._count._all;
      if (name === 'STUDENT') entry.students = row._count._all;
    }
    for (const row of classes) {
      const entry = result.get(row.schoolId);
      if (entry) entry.classes = row._count._all;
    }
    return result;
  }
}

function toSummary(
  school: School,
  counts: Counts = { teachers: 0, students: 0, classes: 0 },
): SchoolSummary {
  return {
    id: school.id,
    name: school.name,
    code: school.code,
    status: school.status,
    createdAt: school.createdAt.toISOString(),
    counts,
  };
}
