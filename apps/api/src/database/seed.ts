import type { PrismaClient } from '../generated/prisma/client.js';
import { RoleName } from '../generated/prisma/enums.js';
import { PERMISSIONS, ROLE_DESCRIPTIONS, ROLE_PERMISSIONS } from './permission-catalogue.js';

export interface SeedOptions {
  /** Email of the first platform administrator. They sign in with Google using this address. */
  adminEmail?: string;
  adminName?: string;
}

export interface SeedSummary {
  roles: number;
  permissions: number;
  rolePermissions: number;
  adminUserId: string | null;
}

/**
 * Idempotent seed: synchronises roles, permissions and role-permission links with the catalogue,
 * and ensures the first platform administrator exists. Safe to run repeatedly.
 */
export async function seedDatabase(
  prisma: PrismaClient,
  options: SeedOptions = {},
): Promise<SeedSummary> {
  return prisma.$transaction(async (tx) => {
    for (const [key, description] of Object.entries(PERMISSIONS)) {
      await tx.permission.upsert({
        where: { key },
        update: { description },
        create: { key, description },
      });
    }

    const permissionIds = new Map(
      (await tx.permission.findMany({ select: { id: true, key: true } })).map((p) => [p.key, p.id]),
    );

    for (const name of Object.values(RoleName)) {
      const role = await tx.role.upsert({
        where: { name },
        update: { description: ROLE_DESCRIPTIONS[name] },
        create: { name, description: ROLE_DESCRIPTIONS[name] },
      });

      const wanted = ROLE_PERMISSIONS[name].map((key) => {
        const id = permissionIds.get(key);
        if (!id) throw new Error(`Permission ${key} missing after upsert`);
        return id;
      });

      await tx.rolePermission.deleteMany({
        where: { roleId: role.id, permissionId: { notIn: wanted } },
      });
      await tx.rolePermission.createMany({
        data: wanted.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      });
    }

    let adminUserId: string | null = null;
    const adminEmail = options.adminEmail?.trim().toLowerCase();
    if (adminEmail) {
      const admin = await tx.user.upsert({
        where: { email: adminEmail },
        update: {},
        create: { email: adminEmail, name: options.adminName?.trim() || 'Platform Administrator' },
      });
      const adminRole = await tx.role.findUniqueOrThrow({ where: { name: RoleName.ADMIN } });
      // Platform-wide role (schoolId null). The partial unique index makes this idempotent.
      await tx.userRole.createMany({
        data: [{ userId: admin.id, roleId: adminRole.id, schoolId: null }],
        skipDuplicates: true,
      });
      adminUserId = admin.id;
    }

    return {
      roles: await tx.role.count(),
      permissions: await tx.permission.count(),
      rolePermissions: await tx.rolePermission.count(),
      adminUserId,
    };
  });
}
