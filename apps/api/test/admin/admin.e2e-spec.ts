import type {
  AdminStudentsResponse,
  AdminUsersResponse,
  AssignmentResponse,
  AttendanceReportResponse,
  AuditLogResponse,
  ClassDetail,
  ClassResponse,
  MyAccessResponse,
  MyAttendanceResponse,
  MyInvitationsResponse,
  MySubmissionResponse,
  RemoveRoleResponse,
  ResultsReportResponse,
  SchoolOverviewResponse,
  SchoolSettingsResponse,
  UserStatusResponse,
} from '@dhiyora/types';
import { addDays, todayIn } from '@dhiyora/validation';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';

describe('Admin dashboard and reports — Sprint 11 (integration, real PostgreSQL)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let schoolA: { id: string; name: string };
  let schoolB: { id: string; name: string };
  let platform: Client;
  let adminA: Client;
  let adminB: Client;
  let teacher: Client;
  let asha: Client;
  let ben: Client;
  let klass: ClassDetail;
  let today: string;

  beforeAll(async () => {
    prisma = createTestPrisma();
    ({ app } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await seedDatabase(prisma, { adminEmail: PLATFORM_ADMIN });
    schoolA = await createSchool(prisma, 'School A');
    schoolB = await createSchool(prisma, 'School B');
    platform = await signIn(app, PLATFORM_ADMIN);
    adminA = await member(schoolA.id, 'admin.a@school.test', 'ADMIN');
    adminB = await member(schoolB.id, 'admin.b@school.test', 'ADMIN');
    teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
    klass = await createClass(teacher, schoolA.id);
    asha = await enrolledStudent(klass, 'asha@school.test', 'Asha');
    ben = await enrolledStudent(klass, 'ben@school.test', 'Ben');
    today = todayIn('Asia/Kolkata');
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  // ── Helpers ──────────────────────────────────────────────────────────

  async function member(schoolId: string, email: string, role: 'ADMIN' | 'TEACHER') {
    await platform.post(`/schools/${schoolId}/invitations`, { email, role }).expect(201);
    const user = await signIn(app, email);
    const { invitations } = (await user.get('/me/invitations').expect(200))
      .body as MyInvitationsResponse;
    await user.post(`/me/invitations/${invitations[0]!.id}/accept`).expect(204);
    return user;
  }

  async function createClass(owner: Client, schoolId: string, body: object = {}) {
    return (
      (
        await owner
          .post(`/schools/${schoolId}/classes`, {
            name: 'Science 8A',
            joinRequiresApproval: false,
            ...body,
          })
          .expect(201)
      ).body as ClassResponse
    ).class;
  }

  async function studentUser(schoolId: string, email: string, name: string) {
    const user = await prisma.user.create({ data: { email, name } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId } });
    await prisma.studentProfile.create({ data: { userId: user.id, schoolId } });
    return user;
  }

  async function enrolledStudent(target: ClassDetail, email: string, name: string) {
    await studentUser(target.school.id, email, name);
    const client = await signIn(app, email, name);
    await client.post('/enrollments/join', { code: target.manage!.classCode }).expect(201);
    return client;
  }

  async function userId(email: string) {
    return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  }

  async function profileId(email: string) {
    return (await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } })).id;
  }

  async function users(client: Client, path: string) {
    return (await client.get(path).expect(200)).body as AdminUsersResponse;
  }

  async function markToday(records: [string, string][]) {
    const body = {
      records: await Promise.all(
        records.map(async ([email, status]) => ({ studentId: await profileId(email), status })),
      ),
    };
    await teacher.put(`/classes/${klass.id}/attendance/${today}`, body).expect(200);
  }

  /** Asha's work is returned with 8/10; Ben's is graded but not returned (does not count). */
  async function gradedAssignment() {
    const created = await teacher
      .post(`/classes/${klass.id}/assignments`, {
        title: '=Essay',
        instructions: 'Write.',
        maxMarks: 10,
        dueAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      })
      .expect(201);
    const a = (created.body as AssignmentResponse).assignment;
    await teacher.post(`/classes/${klass.id}/assignments/${a.id}/publish`).expect(200);
    const path = `/classes/${klass.id}/assignments/${a.id}`;
    for (const [client, marks, returnToStudent] of [
      [asha, 8, true],
      [ben, 3, false],
    ] as const) {
      const { submission } = (
        await client.uploadMany(`${path}/submission`, { textAnswer: 'Answer' }).expect(200)
      ).body as MySubmissionResponse;
      await teacher
        .put(`${path}/submissions/${submission.id}/grade`, {
          marks,
          feedback: null,
          returnToStudent,
        })
        .expect(200);
    }
    return a;
  }

  async function auditActions(schoolId?: string) {
    const rows = await prisma.auditLog.findMany({
      where: schoolId ? { schoolId } : {},
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => r.action);
  }

  /** The CSV as rows of cells (no quoted commas in these tests). */
  function csvRows(text: string) {
    expect(text.startsWith('﻿')).toBe(true);
    return text
      .slice(1)
      .trimEnd()
      .split('\r\n')
      .map((line) => line.split(','));
  }

  // ── S11-1: who sees what ─────────────────────────────────────────────

  describe('S11-1: users and students lists', () => {
    it('a school administrator lists the people in their school only, with roles there', async () => {
      const list = await users(adminA, `/schools/${schoolA.id}/users`);
      expect(list).toMatchObject({ total: 4, page: 1, pageSize: 25 });
      expect(list.users.map((u) => u.email).sort()).toEqual([
        'admin.a@school.test',
        'asha@school.test',
        'ben@school.test',
        'teacher@school.test',
      ]);
      const ashaRow = list.users.find((u) => u.email === 'asha@school.test')!;
      expect(ashaRow.roles).toEqual([
        { role: 'STUDENT', schoolId: schoolA.id, schoolName: 'School A' },
      ]);
      expect(ashaRow.actions).toEqual({ suspend: true, reactivate: false, remove: ['STUDENT'] });
      const self = list.users.find((u) => u.email === 'admin.a@school.test')!;
      expect(self.actions).toEqual({ suspend: false, reactivate: false, remove: [] });

      const filtered = await users(adminA, `/schools/${schoolA.id}/users?role=STUDENT&q=ASH`);
      expect(filtered.users.map((u) => u.email)).toEqual(['asha@school.test']);
      await adminA.get(`/schools/${schoolA.id}/users?role=OWNER`).expect(400);

      // Other schools, other roles and the platform-wide list are refused.
      await adminA.get(`/schools/${schoolB.id}/users`).expect(403);
      await teacher.get(`/schools/${schoolA.id}/users`).expect(403);
      await asha.get(`/schools/${schoolA.id}/users`).expect(403);
      await adminA.get('/users').expect(403);
    });

    it('the platform administrator lists every account', async () => {
      const all = await users(platform, '/users');
      expect(all.users.map((u) => u.email)).toContain('admin.b@school.test');
      expect(all.users.map((u) => u.email)).toContain(PLATFORM_ADMIN);
      const platformRow = all.users.find((u) => u.email === PLATFORM_ADMIN)!;
      expect(platformRow.actions.suspend).toBe(false);
      const admins = await users(platform, '/users?role=ADMIN');
      expect(admins.users.map((u) => u.email).sort()).toEqual([
        'admin.a@school.test',
        'admin.b@school.test',
        PLATFORM_ADMIN,
      ]);
    });

    it('pages through long lists', async () => {
      for (let i = 0; i < 26; i += 1) {
        await studentUser(schoolA.id, `extra${String(i).padStart(2, '0')}@school.test`, `Zed ${i}`);
      }
      const first = await users(adminA, `/schools/${schoolA.id}/users?role=STUDENT`);
      expect(first).toMatchObject({ total: 28, page: 1 });
      expect(first.users).toHaveLength(25);
      const second = await users(adminA, `/schools/${schoolA.id}/users?role=STUDENT&page=2`);
      expect(second.users).toHaveLength(3);
      expect(new Set([...first.users, ...second.users].map((u) => u.id)).size).toBe(28);
    });

    it('S12-6: sorts names alphabetically whatever their case', async () => {
      await studentUser(schoolA.id, 'carol@school.test', 'carol');
      await studentUser(schoolA.id, 'bob@school.test', 'Bob');
      await studentUser(schoolA.id, 'adam@school.test', 'adam');
      const list = await users(adminA, `/schools/${schoolA.id}/users?role=STUDENT`);
      expect(list.users.map((u) => u.name)).toEqual(['adam', 'Asha', 'Ben', 'Bob', 'carol']);
      const students = (await adminA.get(`/schools/${schoolA.id}/students`).expect(200))
        .body as AdminStudentsResponse;
      expect(students.students.map((s) => s.name)).toEqual(['adam', 'Asha', 'Ben', 'Bob', 'carol']);
    });

    it('the students list shows classes and the last 30 days of attendance', async () => {
      await markToday([
        ['asha@school.test', 'PRESENT'],
        ['ben@school.test', 'ABSENT'],
      ]);
      const res = (await adminA.get(`/schools/${schoolA.id}/students`).expect(200))
        .body as AdminStudentsResponse;
      expect(res).toMatchObject({
        total: 2,
        attendanceTo: today,
        attendanceFrom: addDays(today, -29),
      });
      expect(res.students.map((s) => [s.name, s.activeClasses, s.attendance.rate])).toEqual([
        ['Asha', 1, 100],
        ['Ben', 1, 0],
      ]);
      await adminB.get(`/schools/${schoolA.id}/students`).expect(403);
      await teacher.get(`/schools/${schoolA.id}/students`).expect(403);
    });
  });

  // ── S11-2: suspension ────────────────────────────────────────────────

  describe('S11-2: suspending and reactivating accounts', () => {
    it('suspends with a reason, signs the person out at once, and reactivates', async () => {
      const ashaId = await userId('asha@school.test');
      await adminA.post(`/users/${ashaId}/suspend`, { reason: ' ' }).expect(400);
      const suspended = (
        await adminA
          .post(`/users/${ashaId}/suspend`, { reason: 'Shared their account' })
          .expect(200)
      ).body as UserStatusResponse;
      expect(suspended).toMatchObject({ id: ashaId, status: 'SUSPENDED' });

      // Signed out everywhere, and cannot sign in again.
      await asha.get('/auth/me').expect(401);
      expect(await prisma.session.count({ where: { userId: ashaId, revokedAt: null } })).toBe(0);
      await expect(signIn(app, 'asha@school.test')).rejects.toThrow();

      const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: 'user.suspend' } });
      expect(entry).toMatchObject({ schoolId: schoolA.id, entityType: 'User', entityId: ashaId });
      expect(entry.after).toMatchObject({ status: 'SUSPENDED', reason: 'Shared their account' });

      await adminA.post(`/users/${ashaId}/suspend`, { reason: 'Again' }).expect(409);
      const listed = await users(adminA, `/schools/${schoolA.id}/users?status=SUSPENDED`);
      expect(listed.users.map((u) => [u.email, u.actions.reactivate])).toEqual([
        ['asha@school.test', true],
      ]);

      await adminA.post(`/users/${ashaId}/reactivate`).expect(200);
      await adminA.post(`/users/${ashaId}/reactivate`).expect(409);
      const back = await signIn(app, 'asha@school.test');
      await back.get('/me/attendance').expect(200);
      expect(await auditActions(schoolA.id)).toContain('user.reactivate');
    });

    it('refuses self, platform administrators, people of other schools and non-admins', async () => {
      await adminA
        .post(`/users/${await userId('admin.a@school.test')}/suspend`, { reason: 'Myself' })
        .expect(409);
      // The platform administrator is outside school A (not found) …
      const platformId = await userId(PLATFORM_ADMIN);
      await adminA.post(`/users/${platformId}/suspend`, { reason: 'Not allowed' }).expect(404);
      // … and refused even when they also hold a role in the school.
      const teacherRole = await prisma.role.findUniqueOrThrow({ where: { name: 'TEACHER' } });
      await prisma.userRole.create({
        data: { userId: platformId, roleId: teacherRole.id, schoolId: schoolA.id },
      });
      await adminA.post(`/users/${platformId}/suspend`, { reason: 'Not allowed' }).expect(403);
      await platform
        .post(`/users/${await userId(PLATFORM_ADMIN)}/suspend`, { reason: 'Not allowed' })
        .expect(409);

      // Someone with a role in another school too: only "remove from school" for admin A.
      const ashaId = await userId('asha@school.test');
      const role = await prisma.role.findUniqueOrThrow({ where: { name: 'TEACHER' } });
      await prisma.userRole.create({
        data: { userId: ashaId, roleId: role.id, schoolId: schoolB.id },
      });
      await adminA.post(`/users/${ashaId}/suspend`, { reason: 'Rules' }).expect(403);
      const row = (await users(adminA, `/schools/${schoolA.id}/users?q=asha`)).users[0]!;
      expect(row.actions.suspend).toBe(false);
      expect(row.roles).toHaveLength(1);

      // Not in admin B's school at all: not found. Unknown id: not found. Teachers: no permission.
      await adminB
        .post(`/users/${await userId('ben@school.test')}/suspend`, { reason: 'Testing' })
        .expect(404);
      await adminA.post('/users/nope/suspend', { reason: 'Testing' }).expect(404);
      await teacher
        .post(`/users/${await userId('ben@school.test')}/suspend`, { reason: 'Testing' })
        .expect(403);

      // The platform administrator may; each of the person's schools gets an audit entry.
      await platform.post(`/users/${ashaId}/suspend`, { reason: 'Rules' }).expect(200);
      const entries = await prisma.auditLog.findMany({ where: { action: 'user.suspend' } });
      expect(entries.map((e) => e.schoolId).sort()).toEqual([schoolA.id, schoolB.id].sort());
      expect(await prisma.user.count({ where: { status: 'SUSPENDED' } })).toBe(1);
    });
  });

  // ── S11-3: removing someone from a school ────────────────────────────

  describe('S11-3: removing a role in a school', () => {
    const remove = (client: Client, schoolId: string, id: string, role: string) =>
      client.post(`/schools/${schoolId}/users/${id}/remove-role`, { role });

    it('a teacher only once their classes are archived; they lose access to the class', async () => {
      const teacherId = await userId('teacher@school.test');
      const refused = await remove(adminA, schoolA.id, teacherId, 'TEACHER').expect(409);
      expect((refused.body as { message: string }).message).toContain('1 active class');
      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      const res = (await remove(adminA, schoolA.id, teacherId, 'TEACHER').expect(200))
        .body as RemoveRoleResponse;
      expect(res).toEqual({ role: 'TEACHER', endedEnrollments: 0 });
      await teacher.get(`/classes/${klass.id}`).expect(404);
      const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: 'role.revoke' } });
      expect(entry).toMatchObject({ schoolId: schoolA.id, entityId: teacherId });
      expect(entry.before).toEqual({ role: 'TEACHER', schoolId: schoolA.id });
      await remove(adminA, schoolA.id, teacherId, 'TEACHER').expect(404);
    });

    it('a student: their enrollments end, their records stay', async () => {
      await markToday([
        ['asha@school.test', 'PRESENT'],
        ['ben@school.test', 'PRESENT'],
      ]);
      const pending = await createClass(teacher, schoolA.id, {
        name: 'Art',
        joinRequiresApproval: true,
      });
      await asha.post('/enrollments/join', { code: pending.manage!.classCode }).expect(201);

      const ashaId = await userId('asha@school.test');
      const res = (await remove(adminA, schoolA.id, ashaId, 'STUDENT').expect(200))
        .body as RemoveRoleResponse;
      expect(res).toEqual({ role: 'STUDENT', endedEnrollments: 2 });
      const enrollments = await prisma.enrollment.findMany({
        where: { student: { userId: ashaId } },
      });
      expect(enrollments.map((e) => e.status).sort()).toEqual(['REJECTED', 'REMOVED']);
      expect(await prisma.attendance.count({ where: { student: { userId: ashaId } } })).toBe(1);
      expect(
        ((await asha.get('/me/attendance').expect(200)).body as MyAttendanceResponse).classes,
      ).toEqual([]);
      // Ben is untouched.
      expect(await prisma.enrollment.count({ where: { status: 'ACTIVE' } })).toBe(1);
    });

    it('never the last administrator, never yourself, never another school', async () => {
      const adminAId = await userId('admin.a@school.test');
      await remove(platform, schoolA.id, adminAId, 'ADMIN').expect(409);
      await remove(adminA, schoolA.id, adminAId, 'ADMIN').expect(409);
      const second = await member(schoolA.id, 'admin.a2@school.test', 'ADMIN');
      await remove(second, schoolA.id, adminAId, 'ADMIN').expect(200);
      await adminA.get(`/schools/${schoolA.id}/users`).expect(403);

      await adminB
        .post(`/schools/${schoolA.id}/users/${await userId('ben@school.test')}/remove-role`, {
          role: 'STUDENT',
        })
        .expect(403);
      await remove(second, schoolA.id, await userId('ben@school.test'), 'TEACHER').expect(404);
      await remove(second, schoolA.id, await userId('ben@school.test'), 'OWNER').expect(400);
    });
  });

  // ── S11-4: reports ───────────────────────────────────────────────────

  describe('S11-4: reports and exports', () => {
    const range = () => `from=${addDays(today, -6)}&to=${today}`;

    it('attendance report per class, lowest attendance first, and an audited CSV', async () => {
      await markToday([
        ['asha@school.test', 'LATE'],
        ['ben@school.test', 'ABSENT'],
      ]);
      const report = (
        await adminA.get(`/schools/${schoolA.id}/reports/attendance?${range()}`).expect(200)
      ).body as AttendanceReportResponse;
      expect(report.totals).toMatchObject({ late: 1, absent: 1, rate: 50 });
      expect(report.classes).toEqual([
        {
          class: { id: klass.id, name: 'Science 8A', archived: false, teacherName: 'teacher' },
          students: 2,
          daysMarked: 1,
          totals: expect.objectContaining({ rate: 50 }) as unknown,
        },
      ]);
      expect(report.lowest.map((r) => [r.student.name, r.totals.rate])).toEqual([
        ['Ben', 0],
        ['Asha', 100],
      ]);

      // A name a spreadsheet would run as a formula is exported as text.
      await prisma.user.update({ where: { email: 'ben@school.test' }, data: { name: '=SUM(A1)' } });
      const res = await adminA
        .get(`/schools/${schoolA.id}/reports/attendance/export?${range()}`)
        .expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['content-disposition']).toContain(
        `attendance-school-a-${addDays(today, -6)}-to-${today}.csv`,
      );
      const rows = csvRows(res.text);
      expect(rows[0]).toEqual([
        'Class',
        'Teacher',
        'Student',
        'Email',
        'Present',
        'Late',
        'Absent',
        'Excused',
        'Attendance %',
      ]);
      expect(rows.slice(1).map((r) => [r[2], r[8]])).toEqual([
        ["'=SUM(A1)", '0'],
        ['Asha', '100'],
      ]);
      expect(await auditActions(schoolA.id)).toContain('attendance.report.export');
    });

    it('results report counts returned work only; class and school CSVs', async () => {
      await gradedAssignment();
      const report = (
        await adminA.get(`/schools/${schoolA.id}/reports/results?${range()}`).expect(200)
      ).body as ResultsReportResponse;
      expect(report.classes).toHaveLength(1);
      expect(report.classes[0]).toMatchObject({ gradedItems: 1, average: 80 });
      expect(report.classes[0]!.students).toEqual([
        {
          student: expect.objectContaining({ name: 'Asha' }) as unknown,
          items: 1,
          marks: 8,
          maxMarks: 10,
          average: 80,
        },
      ]);

      const school = await adminA
        .get(`/schools/${schoolA.id}/reports/results/export?${range()}`)
        .expect(200);
      expect(csvRows(school.text)).toEqual([
        ['Class', 'Teacher', 'Student', 'Email', 'Graded items', 'Marks', 'Out of', 'Average %'],
        ['Science 8A', 'teacher', 'Asha', 'asha@school.test', '1', '8', '10', '80'],
      ]);

      // The class's own export (teacher and school administrators): one column per item.
      const own = await teacher.get(`/classes/${klass.id}/results/export`).expect(200);
      expect(own.headers['content-disposition']).toContain('results-science-8a.csv');
      const rows = csvRows(own.text);
      // The title starts like a formula, so it is exported as text; a comma means quotes.
      expect(own.text.slice(1).split('\r\n')[0]).toBe(
        `Student,Email,"'=Essay (assignment, out of 10)",Average %`,
      );
      expect(rows.slice(1)).toEqual([
        ['Asha', 'asha@school.test', '8', '80'],
        ['Ben', 'ben@school.test', '', ''],
      ]);
      await adminA.get(`/classes/${klass.id}/results/export`).expect(200);
      await asha.get(`/classes/${klass.id}/results/export`).expect(404);
      await adminB.get(`/classes/${klass.id}/results/export`).expect(404);
      const actions = await auditActions(schoolA.id);
      expect(actions.filter((a) => a === 'results.export')).toHaveLength(2);
      expect(actions).toContain('results.report.export');
    });

    it('checks the period and the school', async () => {
      await adminA
        .get(`/schools/${schoolA.id}/reports/attendance?from=${today}&to=${addDays(today, -1)}`)
        .expect(400);
      await adminA
        .get(`/schools/${schoolA.id}/reports/results?from=2025-01-01&to=2026-12-31`)
        .expect(400);
      await adminA.get(`/schools/${schoolA.id}/reports/results`).expect(400);
      await adminA.get(`/schools/${schoolB.id}/reports/attendance?${range()}`).expect(403);
      await adminB.get(`/schools/${schoolA.id}/reports/results/export?${range()}`).expect(403);
      await teacher.get(`/schools/${schoolA.id}/reports/attendance?${range()}`).expect(403);
    });
  });

  // ── S11-5: settings ──────────────────────────────────────────────────

  describe('S11-5: school settings', () => {
    const path = () => `/schools/${schoolA.id}/settings`;

    it('changes name, time zone and the class default, audited with old and new values', async () => {
      const before = (await adminA.get(path()).expect(200)).body as SchoolSettingsResponse;
      expect(before.settings).toMatchObject({
        name: 'School A',
        timezone: 'Asia/Kolkata',
        defaultJoinRequiresApproval: true,
        status: 'ACTIVE',
      });

      const after = (
        await adminA
          .patch(path(), {
            timezone: 'Europe/London',
            defaultJoinRequiresApproval: false,
            name: 'School A',
          })
          .expect(200)
      ).body as SchoolSettingsResponse;
      expect(after.settings).toMatchObject({
        timezone: 'Europe/London',
        defaultJoinRequiresApproval: false,
      });
      const entry = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'school.settings.update' },
      });
      expect(entry.before).toEqual({ timezone: 'Asia/Kolkata', defaultJoinRequiresApproval: true });
      expect(entry.after).toEqual({
        timezone: 'Europe/London',
        defaultJoinRequiresApproval: false,
      });

      // Saving the same values records nothing.
      await adminA.patch(path(), { timezone: 'Europe/London' }).expect(200);
      expect((await auditActions()).filter((a) => a === 'school.settings.update')).toHaveLength(1);

      // New classes follow the school's default; teachers see it.
      const access = (await teacher.get('/me/access').expect(200)).body as MyAccessResponse;
      expect(access.memberships.find((m) => m.schoolId === schoolA.id)).toMatchObject({
        defaultJoinRequiresApproval: false,
      });
      const created = (
        await teacher.post(`/schools/${schoolA.id}/classes`, { name: 'Default' }).expect(201)
      ).body as ClassResponse;
      expect(created.class.manage!.joinRequiresApproval).toBe(false);
    });

    it('refuses bad values, read-only fields and other people', async () => {
      await adminA.patch(path(), { timezone: 'Mars/Base' }).expect(400);
      await adminA.patch(path(), { code: 'new-code' }).expect(400);
      await adminA.patch(path(), { status: 'INACTIVE' }).expect(400);
      await adminA.patch(path(), {}).expect(400);
      await teacher.get(path()).expect(403);
      await adminB.patch(path(), { name: 'Taken over' }).expect(403);
      expect((await prisma.school.findUniqueOrThrow({ where: { id: schoolA.id } })).name).toBe(
        'School A',
      );
    });
  });

  // ── S11-6: audit log (AUD-01) ────────────────────────────────────────

  describe('S11-6, AUD-01: the audit log', () => {
    async function log(client: Client, query = '') {
      return (await client.get(`/audit-logs${query}`).expect(200)).body as AuditLogResponse;
    }

    it('school administrators see their schools; the platform administrator sees all', async () => {
      await adminA.patch(`/schools/${schoolA.id}/settings`, { name: 'School A+' }).expect(200);
      await adminA
        .post(`/users/${await userId('ben@school.test')}/suspend`, { reason: 'Test' })
        .expect(200);

      const own = await log(adminA);
      expect(own.entries.length).toBeGreaterThan(0);
      expect(own.entries.every((e) => e.school?.id === schoolA.id)).toBe(true);
      expect(own.entries[0]).toMatchObject({
        action: 'user.suspend',
        actor: { email: 'admin.a@school.test' },
        school: { name: 'School A+' },
      });
      await adminA.get(`/audit-logs?schoolId=${schoolB.id}`).expect(403);
      await teacher.get('/audit-logs').expect(403);
      await asha.get('/audit-logs').expect(403);

      const all = await log(platform);
      const schools = new Set(all.entries.map((e) => e.school?.id));
      expect(schools.has(schoolA.id) && schools.has(schoolB.id)).toBe(true);
    });

    it('filters by action, person and dates, and pages newest first', async () => {
      await adminA.patch(`/schools/${schoolA.id}/settings`, { name: 'One' }).expect(200);
      await adminA.patch(`/schools/${schoolA.id}/settings`, { name: 'Two' }).expect(200);
      await adminA.patch(`/schools/${schoolA.id}/settings`, { name: 'Three' }).expect(200);

      const settings = await log(adminA, `?schoolId=${schoolA.id}&action=school.`);
      expect(settings.entries.map((e) => (e.after as { name: string }).name)).toEqual([
        'Three',
        'Two',
        'One',
      ]);
      const byTeacher = await log(adminA, '?actor=teacher@');
      expect(byTeacher.entries.length).toBeGreaterThan(0);
      expect(byTeacher.entries.every((e) => e.actor?.email === 'teacher@school.test')).toBe(true);

      const page1 = await log(adminA, '?action=school.settings&limit=2');
      expect(page1.entries).toHaveLength(2);
      expect(page1.nextCursor).not.toBeNull();
      const page2 = await log(adminA, `?action=school.settings&limit=2&before=${page1.nextCursor}`);
      expect(page2.entries.map((e) => (e.after as { name: string }).name)).toEqual(['One']);
      expect(page2.nextCursor).toBeNull();

      expect(
        (await log(adminA, `?schoolId=${schoolA.id}&from=${today}&to=${today}`)).entries.length,
      ).toBeGreaterThan(0);
      expect((await log(adminA, `?from=${addDays(today, 1)}`)).entries).toEqual([]);
      await adminA.get('/audit-logs?before=unknown').expect(404);
      // A cursor from another school is not found either.
      const other = await log(platform, `?schoolId=${schoolB.id}`);
      await adminA.get(`/audit-logs?before=${other.entries[0]!.id}`).expect(404);
      await adminA.get("/audit-logs?action=x';--").expect(400);
    });
  });

  // ── S11-7: overview ──────────────────────────────────────────────────

  describe('S11-7: overview figures', () => {
    it('counts people, classes, waiting requests, attendance and recent activity', async () => {
      await markToday([
        ['asha@school.test', 'PRESENT'],
        ['ben@school.test', 'ABSENT'],
      ]);
      const art = await createClass(teacher, schoolA.id, {
        name: 'Art',
        joinRequiresApproval: true,
      });
      await asha.post('/enrollments/join', { code: art.manage!.classCode }).expect(201);
      const hopeful = await signIn(app, 'hopeful@school.test');
      const code = (await prisma.school.findUniqueOrThrow({ where: { id: schoolA.id } })).code;
      await hopeful.post('/access-requests', { schoolCode: code }).expect(201);

      const overview = (await adminA.get(`/schools/${schoolA.id}/overview`).expect(200))
        .body as SchoolOverviewResponse;
      expect(overview).toMatchObject({
        school: { id: schoolA.id, name: 'School A', timezone: 'Asia/Kolkata' },
        counts: { teachers: 1, students: 2, classes: 2 },
        pending: { joinRequests: 1, accessRequests: 1 },
        attendance: { from: addDays(today, -29), to: today },
      });
      expect(overview.attendance.totals).toMatchObject({ present: 1, absent: 1, rate: 50 });
      expect(overview.recentActivity).toHaveLength(5);
      expect(overview.recentActivity!.every((e) => e.school?.id === schoolA.id)).toBe(true);

      await adminB.get(`/schools/${schoolA.id}/overview`).expect(403);
      await teacher.get(`/schools/${schoolA.id}/overview`).expect(403);
    });
  });
});
