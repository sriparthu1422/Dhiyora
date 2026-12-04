import type { AuthUser, ClassDetail } from '@dhiyora/types';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { can, hasSchoolRole } from '../access/permissions.js';
import type { PermissionKey } from '../database/permission-catalogue.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const CLASS_INCLUDE = {
  school: { select: { id: true, name: true, status: true } },
  teacher: { select: { userId: true, user: { select: { name: true } } } },
  subjects: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
} satisfies Prisma.ClassInclude;

export type ClassWithRelations = Prisma.ClassGetPayload<{ include: typeof CLASS_INCLUDE }>;

/**
 * Who may see or change a class (Phase 1.6, CLS-05). Every check is made on the server:
 * - the class's own teacher manages it (holding the permission in the class's school);
 * - school administrators (and the platform administrator) may view it;
 * - a student may view it only with an active enrollment.
 * Anyone else gets "Class not found", so classes of other schools cannot be discovered.
 */
@Injectable()
export class ClassAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** The class and how the viewer relates to it, or null when the viewer may not see it. */
  async resolve(
    actor: AuthUser,
    classId: string,
  ): Promise<{ klass: ClassWithRelations; viewerRole: ClassDetail['viewerRole'] } | null> {
    if (actor.status !== 'ACTIVE') return null;
    const klass = await this.prisma.class.findUnique({
      where: { id: classId },
      include: CLASS_INCLUDE,
    });
    if (!klass || klass.school.status !== 'ACTIVE') return null;
    const { schoolId } = klass;

    if (klass.teacher.userId === actor.id && can(actor, 'class.update', schoolId)) {
      return { klass, viewerRole: 'teach' };
    }
    if (can(actor, 'class.manage', schoolId)) return { klass, viewerRole: 'administer' };
    if (can(actor, 'class.view', schoolId) && hasSchoolRole(actor, 'STUDENT', schoolId)) {
      const enrolled = await this.prisma.enrollment.count({
        where: { classId, status: 'ACTIVE', student: { userId: actor.id } },
      });
      if (enrolled > 0) return { klass, viewerRole: 'student' };
    }
    return null;
  }

  /** Any viewer (teacher, school administrator or enrolled student). */
  async requireViewer(actor: AuthUser, classId: string) {
    const access = await this.resolve(actor, classId);
    if (!access) throw new NotFoundException('Class not found');
    return access;
  }

  /** The class's teacher or a school administrator (e.g. to read the student list). */
  async requireStaff(actor: AuthUser, classId: string) {
    const access = await this.resolve(actor, classId);
    if (!access || access.viewerRole === 'student') {
      throw new NotFoundException('Class not found');
    }
    return access;
  }

  /**
   * The class's own teacher holding `permission` in the class's school. School administrators can
   * view but not change classes in Sprint 6. Archived classes cannot be changed unless allowed.
   */
  async requireTeacher(
    actor: AuthUser,
    classId: string,
    permission: PermissionKey = 'class.update',
    options: { allowArchived?: boolean } = {},
  ): Promise<ClassWithRelations> {
    const access = await this.resolve(actor, classId);
    if (
      !access ||
      access.viewerRole !== 'teach' ||
      !can(actor, permission, access.klass.schoolId)
    ) {
      throw new NotFoundException('Class not found');
    }
    if (access.klass.archivedAt && !options.allowArchived) {
      throw new ConflictException('This class is archived. Restore it to make changes.');
    }
    return access.klass;
  }
}
