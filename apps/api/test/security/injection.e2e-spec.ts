import type {
  AdminStudentsResponse,
  AdminUsersResponse,
  AuditLogResponse,
  ClassResponse,
  MyInvitationsResponse,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';

/**
 * S12-3: SQL injection and stored cross-site scripting. Every search and filter goes through
 * Prisma (parameterised queries); the two raw queries are tagged templates with parameters. These
 * tests send attack strings to every free-text input and check that they are only ever data.
 */

const PLATFORM_ADMIN = 'platform.admin@school.test';

const SQL_PAYLOADS = [
  "' OR '1'='1",
  "' OR 1=1 --",
  '\'; DROP TABLE "User"; --',
  '" OR ""="',
  '\') UNION SELECT id, email FROM "User" --',
  '\\',
  "%' OR '%'='",
  "1'; SELECT pg_sleep(3); --",
];

/** HTML and script that must come back exactly as typed (React shows it as text; S12-3 browser test). */
const HTML_PAYLOADS = [
  '<script>window.__xss = 1</script>',
  '<img src=x onerror="window.__xss = 1">',
  '"><svg onload=alert(1)>',
];

describe('S12-3 SQL injection and stored HTML (integration, real PostgreSQL)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let schoolA: { id: string };
  let schoolB: { id: string };
  let platform: Client;
  let adminA: Client;
  let teacher: Client;
  let student: Client;

  beforeAll(async () => {
    prisma = createTestPrisma();
    ({ app } = await createTestApp());
    await resetDatabase(prisma);
    await seedDatabase(prisma, { adminEmail: PLATFORM_ADMIN });
    schoolA = await createSchool(prisma, 'School A');
    schoolB = await createSchool(prisma, 'School B');
    platform = await signIn(app, PLATFORM_ADMIN);
    adminA = await member(schoolA.id, 'admin.a@school.test', 'ADMIN');
    teacher = await member(schoolA.id, 'teacher.a@school.test', 'TEACHER');
    await member(schoolB.id, 'secret.b@school.test', 'TEACHER');
    await studentUser(schoolA.id, 'asha@school.test', 'Asha');
    await studentUser(schoolB.id, 'bea.secret@school.test', 'Bea Secret');
    student = await signIn(app, 'asha@school.test', 'Asha');
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  async function member(schoolId: string, email: string, role: 'ADMIN' | 'TEACHER') {
    await platform.post(`/schools/${schoolId}/invitations`, { email, role }).expect(201);
    const user = await signIn(app, email);
    const { invitations } = (await user.get('/me/invitations').expect(200))
      .body as MyInvitationsResponse;
    await user.post(`/me/invitations/${invitations[0]!.id}/accept`).expect(204);
    return user;
  }

  async function studentUser(schoolId: string, email: string, name: string) {
    const user = await prisma.user.create({ data: { email, name } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId } });
    await prisma.studentProfile.create({ data: { userId: user.id, schoolId } });
  }

  const q = (value: string) => encodeURIComponent(value);

  it.each(SQL_PAYLOADS)('treats %j as plain text in every search and filter', async (payload) => {
    const started = Date.now();

    const users = (await adminA.get(`/schools/${schoolA.id}/users?q=${q(payload)}`).expect(200))
      .body as AdminUsersResponse;
    expect(users.users.every((u) => u.email.endsWith('@school.test'))).toBe(true);
    expect(users.users.some((u) => u.email.includes('.b@') || u.email.includes('secret'))).toBe(
      false,
    );

    const students = (
      await adminA.get(`/schools/${schoolA.id}/students?q=${q(payload)}`).expect(200)
    ).body as AdminStudentsResponse;
    expect(JSON.stringify(students)).not.toContain('Bea Secret');

    await platform.get(`/users?q=${q(payload)}`).expect(200);

    const audit = (await adminA.get(`/audit-logs?actor=${q(payload)}`).expect(200))
      .body as AuditLogResponse;
    expect(audit.entries.every((e) => e.school?.id === schoolA.id)).toBe(true);
    // Filters with a fixed shape refuse the string outright.
    await adminA.get(`/audit-logs?action=${q(payload)}`).expect(400);
    await adminA.get(`/schools/${schoolA.id}/reports/attendance?from=${q(payload)}`).expect(400);
    await student.post('/enrollments/join', { code: payload }).expect(400);

    // In a path, the string is only an id that does not exist.
    const byId = await teacher.get(`/classes/${q(payload)}`);
    expect([403, 404]).toContain(byId.status);
    const otherSchool = await adminA.get(`/schools/${q(payload)}/users`);
    expect([400, 403, 404]).toContain(otherSchool.status);

    // pg_sleep never ran.
    expect(Date.now() - started).toBeLessThan(2_500);
  });

  it('leaves every table and row in place', async () => {
    expect(await prisma.user.count()).toBe(6);
    expect(await prisma.school.count()).toBe(2);
    expect(await prisma.enrollment.count()).toBe(0);
  });

  it('stores HTML and script exactly as typed and returns them as JSON data, never as a page', async () => {
    for (const payload of HTML_PAYLOADS) {
      const created = await teacher
        .post(`/schools/${schoolA.id}/classes`, { name: payload, joinRequiresApproval: false })
        .expect(201);
      expect(created.headers['content-type']).toMatch(/^application\/json/);
      expect(created.headers['x-content-type-options']).toBe('nosniff');
      const { class: klass } = created.body as ClassResponse;
      expect(klass.name).toBe(payload);

      const read = await teacher.get(`/classes/${klass.id}`).expect(200);
      expect(read.headers['content-type']).toMatch(/^application\/json/);
      expect((read.body as { class: { name: string } }).class.name).toBe(payload);
    }
  });

  it('keeps the other school out of every result (the strings never widened a query)', async () => {
    const all = (await adminA.get(`/schools/${schoolA.id}/users`).expect(200))
      .body as AdminUsersResponse;
    expect(all.users.map((u) => u.email).sort()).toEqual(
      ['admin.a@school.test', 'asha@school.test', 'teacher.a@school.test'].sort(),
    );
    expect(schoolB.id).not.toBe(schoolA.id);
  });
});
