import type { AuthUser, Membership, Profile, UpdateProfileRequest } from '@dhiyora/types';
import { Injectable, NotFoundException } from '@nestjs/common';
import { permissionsOf } from '../access/permissions.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string): Promise<Profile> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        teacherProfiles: { include: { school: { select: { name: true } } } },
        studentProfiles: { include: { school: { select: { name: true } } } },
        roles: { where: { role: { name: 'STUDENT' } }, select: { schoolId: true } },
      },
    });
    // A student profile is created with a class join request (Sprint 6); it is shown only once the
    // teacher has approved and the user holds the STUDENT role in that school.
    const studentSchools = new Set(user.roles.map((r) => r.schoolId));
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      avatarUrl: user.avatarUrl,
      teacherProfiles: user.teacherProfiles.map((t) => ({
        schoolId: t.schoolId,
        schoolName: t.school.name,
        title: t.title,
        bio: t.bio,
      })),
      studentProfiles: user.studentProfiles
        .filter((s) => studentSchools.has(s.schoolId))
        .map((s) => ({
          schoolId: s.schoolId,
          schoolName: s.school.name,
          studentNumber: s.studentNumber,
          gradeLevel: s.gradeLevel,
        })),
    };
  }

  /** USER-01: users edit their display name; teachers edit the title and bio of their own profile. */
  async update(user: AuthUser, input: UpdateProfileRequest): Promise<Profile> {
    await this.prisma.$transaction(async (tx) => {
      if (input.name !== undefined) {
        await tx.user.update({ where: { id: user.id }, data: { name: input.name } });
      }
      if (input.teacherProfile) {
        const { schoolId, title, bio } = input.teacherProfile;
        const result = await tx.teacherProfile.updateMany({
          where: { userId: user.id, schoolId },
          data: {
            ...(title !== undefined ? { title } : {}),
            ...(bio !== undefined ? { bio } : {}),
          },
        });
        if (result.count === 0) throw new NotFoundException('Teacher profile not found');
      }
    });
    return this.get(user.id);
  }

  /** The user's roles and effective permissions, grouped by school (platform-wide first). */
  async memberships(user: AuthUser): Promise<Membership[]> {
    const schoolIds = [...new Set(user.roles.map((r) => r.schoolId).filter((id) => id !== null))];
    const schools = await this.prisma.school.findMany({
      where: { id: { in: schoolIds } },
      select: { id: true, name: true, defaultJoinRequiresApproval: true },
    });
    const byId = new Map(schools.map((s) => [s.id, s]));
    const groups = new Map<string | null, AuthUser['roles']>();
    for (const role of user.roles) {
      groups.set(role.schoolId, [...(groups.get(role.schoolId) ?? []), role]);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : 0))
      .map(([schoolId, roles]) => ({
        schoolId,
        schoolName: schoolId === null ? null : (byId.get(schoolId)?.name ?? null),
        defaultJoinRequiresApproval:
          schoolId === null ? null : (byId.get(schoolId)?.defaultJoinRequiresApproval ?? true),
        roles: roles.map((r) => r.role),
        permissions: permissionsOf(roles),
      }));
  }
}
