// CLI entry point: `pnpm db:seed` (builds the API, then runs this file from dist/).
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { z } from 'zod';
import { PrismaClient } from '../generated/prisma/client.js';
import { seedDatabase } from './seed.js';

const rootEnv = new URL('../../../../.env', import.meta.url);
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

const env = z
  .object({
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    SEED_ADMIN_EMAIL: z.email('SEED_ADMIN_EMAIL must be a valid email').optional(),
    SEED_ADMIN_NAME: z.string().optional(),
  })
  .parse({
    DATABASE_URL: process.env.DATABASE_URL,
    SEED_ADMIN_EMAIL: process.env.SEED_ADMIN_EMAIL || undefined,
    SEED_ADMIN_NAME: process.env.SEED_ADMIN_NAME || undefined,
  });

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });

try {
  const summary = await seedDatabase(prisma, {
    adminEmail: env.SEED_ADMIN_EMAIL,
    adminName: env.SEED_ADMIN_NAME,
  });
  console.log(
    `Seed complete: ${summary.roles} roles, ${summary.permissions} permissions, ` +
      `${summary.rolePermissions} role-permission links` +
      (summary.adminUserId
        ? ', platform admin ensured.'
        : '. (SEED_ADMIN_EMAIL not set — no admin created.)'),
  );
} finally {
  await prisma.$disconnect();
}
