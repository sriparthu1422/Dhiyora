// End-to-end test fixtures (used by apps/web/e2e/global-setup.ts after `pnpm build`).
// Seeds roles/permissions and a test platform admin, ensures one test school, and writes their
// identifiers to the given JSON file. Runs against DATABASE_URL (the TEST database).
//
// Also ensures one teacher and one student in that school (fixed test accounts), and a second
// school so screens that choose between schools always have a choice (Sprint 6).
//
// Usage: node test/fixtures/e2e-fixtures.mjs <output.json> <admin-email>
import { writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { seedDatabase } from '../../dist/database/seed.js';
import { PrismaClient } from '../../dist/generated/prisma/client.js';

const [, , outputFile, adminEmail] = process.argv;
if (!outputFile || !adminEmail || !process.env.DATABASE_URL) {
  throw new Error('Usage: DATABASE_URL=… node e2e-fixtures.mjs <output.json> <admin-email>');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
try {
  await seedDatabase(prisma, { adminEmail, adminName: 'E2E Platform Admin' });
  const school = await prisma.school.upsert({
    where: { code: 'e2e-school' },
    update: { status: 'ACTIVE' },
    create: { name: 'E2E School', code: 'e2e-school' },
  });
  const otherSchool = await prisma.school.upsert({
    where: { code: 'e2e-other-school' },
    update: { status: 'ACTIVE' },
    create: { name: 'E2E Other School', code: 'e2e-other-school' },
  });
  const teacherEmail = 'e2e-teacher@school.test';
  const studentEmail = 'e2e-student@school.test';
  for (const [email, name, roleName] of [
    [teacherEmail, 'E2E Teacher', 'TEACHER'],
    [studentEmail, 'E2E Student', 'STUDENT'],
  ]) {
    const user = await prisma.user.upsert({
      where: { email },
      update: { status: 'ACTIVE' },
      create: { email, name },
    });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: roleName } });
    await prisma.userRole.createMany({
      data: [{ userId: user.id, roleId: role.id, schoolId: school.id }],
      skipDuplicates: true,
    });
    const membership = { userId_schoolId: { userId: user.id, schoolId: school.id } };
    const profile = roleName === 'TEACHER' ? prisma.teacherProfile : prisma.studentProfile;
    await profile.upsert({
      where: membership,
      update: {},
      create: { userId: user.id, schoolId: school.id },
    });
  }
  writeFileSync(
    outputFile,
    JSON.stringify({
      adminEmail,
      teacherEmail,
      studentEmail,
      school: { id: school.id, code: school.code, name: school.name },
      otherSchool: { id: otherSchool.id, code: otherSchool.code, name: otherSchool.name },
    }),
  );
} finally {
  await prisma.$disconnect();
}
