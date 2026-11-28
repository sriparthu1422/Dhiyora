import { PERMISSIONS, ROLE_PERMISSIONS } from '../../src/database/permission-catalogue.js';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestPrisma, resetDatabase } from '../db.js';

describe('Database seed (integration, real PostgreSQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const expectedLinks = Object.values(ROLE_PERMISSIONS).reduce((n, keys) => n + keys.length, 0);

  it('creates the three roles and the full permission catalogue', async () => {
    const summary = await seedDatabase(prisma);
    expect(summary.roles).toBe(3);
    expect(summary.permissions).toBe(Object.keys(PERMISSIONS).length);
    expect(summary.rolePermissions).toBe(expectedLinks);
    expect(summary.adminUserId).toBeNull();
  });

  it('is idempotent', async () => {
    await seedDatabase(prisma, { adminEmail: 'admin@example.test' });
    const second = await seedDatabase(prisma, { adminEmail: 'admin@example.test' });
    expect(second.roles).toBe(3);
    expect(second.rolePermissions).toBe(expectedLinks);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.userRole.count()).toBe(1);
  });

  it('creates the first platform admin with a normalised email and a platform-wide ADMIN role', async () => {
    const summary = await seedDatabase(prisma, { adminEmail: '  Admin@Example.TEST ' });
    const admin = await prisma.user.findUniqueOrThrow({
      where: { id: summary.adminUserId! },
      include: { roles: { include: { role: true } } },
    });
    expect(admin.email).toBe('admin@example.test');
    expect(admin.status).toBe('ACTIVE');
    expect(admin.roles).toHaveLength(1);
    expect(admin.roles[0]?.role.name).toBe('ADMIN');
    expect(admin.roles[0]?.schoolId).toBeNull();
  });

  it('does not reactivate a suspended admin when re-run', async () => {
    const { adminUserId } = await seedDatabase(prisma, { adminEmail: 'admin@example.test' });
    await prisma.user.update({ where: { id: adminUserId! }, data: { status: 'SUSPENDED' } });
    await seedDatabase(prisma, { adminEmail: 'admin@example.test' });
    const admin = await prisma.user.findUniqueOrThrow({ where: { id: adminUserId! } });
    expect(admin.status).toBe('SUSPENDED');
  });

  it('removes a stale role-permission link when re-run', async () => {
    await seedDatabase(prisma);
    const student = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    const teacherOnly = await prisma.permission.findUniqueOrThrow({
      where: { key: 'submission.grade' },
    });
    await prisma.rolePermission.create({
      data: { roleId: student.id, permissionId: teacherOnly.id },
    });
    await seedDatabase(prisma);
    expect(
      await prisma.rolePermission.count({
        where: { roleId: student.id, permissionId: teacherOnly.id },
      }),
    ).toBe(0);
  });
});
