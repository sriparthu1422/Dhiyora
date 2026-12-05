import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { drainBackgroundWork } from './app.js';
import { getTestDatabaseUrl } from './test-env.js';

/** Prisma client connected to the test database. */
export function createTestPrisma(): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: getTestDatabaseUrl() }) });
}

/**
 * Removes all rows from every application table (keeps the migrations table), after the running
 * test apps have finished their background work.
 */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await drainBackgroundWork();
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
