// End-to-end test fixtures (used by apps/web/e2e/global-setup.ts after `pnpm build`).
// Seeds roles/permissions and a test platform admin, ensures one test school, and writes their
// identifiers to the given JSON file. Runs against DATABASE_URL (the TEST database).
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
  writeFileSync(
    outputFile,
    JSON.stringify({ adminEmail, school: { id: school.id, code: school.code, name: school.name } }),
  );
} finally {
  await prisma.$disconnect();
}
