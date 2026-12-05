import type {
  AttendanceSheetResponse,
  AttendanceSummaryResponse,
  ClassDetail,
  ClassResponse,
  MyAttendanceResponse,
  MyInvitationsResponse,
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

describe('Attendance — Sprint 10 (integration, real PostgreSQL)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let schoolA: { id: string };
  let schoolB: { id: string };
  let platform: Client;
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

  async function createClass(owner: Client, schoolId: string, name = 'Science 8A') {
    return (
      (
        await owner
          .post(`/schools/${schoolId}/classes`, { name, joinRequiresApproval: false })
          .expect(201)
      ).body as ClassResponse
    ).class;
  }

  async function enrolledStudent(target: ClassDetail, email: string, name: string) {
    const user = await prisma.user.create({ data: { email, name } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id, schoolId: target.school.id },
    });
    await prisma.studentProfile.create({ data: { userId: user.id, schoolId: target.school.id } });
    const client = await signIn(app, email, name);
    await client.post('/enrollments/join', { code: target.manage!.classCode }).expect(201);
    return client;
  }

  async function profileId(email: string) {
    const profile = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
    return profile.id;
  }

  const url = (suffix = '', classId = klass.id) => `/classes/${classId}/attendance${suffix}`;

  async function sheet(user: Client, date?: string, expected = 200) {
    const res = await user.get(url(date ? `?date=${date}` : '')).expect(expected);
    return res.body as AttendanceSheetResponse;
  }

  function save(user: Client, date: string, records: object[]) {
    return user.put(url(`/${date}`), { records });
  }

  async function auditActions(): Promise<string[]> {
    return (await prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((l) => l.action);
  }

  // ── ATT-01 ───────────────────────────────────────────────────────────

  describe('ATT-01: mark attendance', () => {
    it('saves the class for a day, then changes one student with an audited before and after', async () => {
      const empty = await sheet(teacher);
      expect(empty).toMatchObject({ date: today, today, timezone: 'Asia/Kolkata', marked: false });
      expect(empty.canMark).toBe(true);
      expect(empty.rows.map((r) => [r.student.name, r.status])).toEqual([
        ['Asha', null],
        ['Ben', null],
      ]);

      const [ashaId, benId] = [
        await profileId('asha@school.test'),
        await profileId('ben@school.test'),
      ];
      const saved = (
        await save(teacher, today, [
          { studentId: ashaId, status: 'PRESENT' },
          { studentId: benId, status: 'ABSENT', note: '  Fever ' },
        ]).expect(200)
      ).body as AttendanceSheetResponse;
      expect(saved.marked).toBe(true);
      expect(saved.rows.map((r) => [r.student.name, r.status, r.note])).toEqual([
        ['Asha', 'PRESENT', null],
        ['Ben', 'ABSENT', 'Fever'],
      ]);
      const stored = await prisma.attendance.findMany();
      expect(stored).toHaveLength(2);
      expect(stored.every((r) => r.schoolId === schoolA.id && r.classId === klass.id)).toBe(true);

      // The same values again change nothing and add no audit entry.
      await save(teacher, today, [{ studentId: ashaId, status: 'PRESENT' }]).expect(200);
      expect((await auditActions()).filter((a) => a.startsWith('attendance.'))).toEqual([
        'attendance.mark',
      ]);

      await save(teacher, today, [{ studentId: benId, status: 'LATE', note: null }]).expect(200);
      const update = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'attendance.update' },
      });
      expect(update.before).toEqual({
        date: today,
        records: { [benId]: { status: 'ABSENT', note: 'Fever' } },
      });
      expect(update.after).toEqual({
        date: today,
        records: { [benId]: { status: 'LATE', note: null } },
      });
      expect((await sheet(teacher)).rows.find((r) => r.student.id === benId)?.status).toBe('LATE');
    });

    it('S10-1: earlier days can be marked and changed, future days cannot', async () => {
      const ashaId = await profileId('asha@school.test');
      const lastWeek = addDays(today, -7);
      await save(teacher, lastWeek, [{ studentId: ashaId, status: 'EXCUSED' }]).expect(200);
      expect((await sheet(teacher, lastWeek)).rows[0]).toMatchObject({ status: 'EXCUSED' });

      const tomorrow = addDays(today, 1);
      await save(teacher, tomorrow, [{ studentId: ashaId, status: 'PRESENT' }]).expect(400);
      await sheet(teacher, tomorrow, 400);
      await save(teacher, '2026-02-30', [{ studentId: ashaId, status: 'PRESENT' }]).expect(400);
      await sheet(teacher, 'yesterday', 400);
      expect(await prisma.attendance.count()).toBe(1);
    });

    it('S10-3: "today" follows the school’s time zone', async () => {
      // UTC+14 and UTC−11 are 25 hours apart, so their dates always differ.
      await prisma.school.update({
        where: { id: schoolA.id },
        data: { timezone: 'Pacific/Kiritimati' },
      });
      const ahead = await sheet(teacher);
      expect(ahead.today).toBe(todayIn('Pacific/Kiritimati'));
      await prisma.school.update({
        where: { id: schoolA.id },
        data: { timezone: 'Pacific/Pago_Pago' },
      });
      const behind = await sheet(teacher);
      expect(behind.today).toBe(todayIn('Pacific/Pago_Pago'));
      expect(behind.today < ahead.today).toBe(true);
      // The day that is already "today" in Kiritimati is still in the future here.
      await save(teacher, ahead.today, [
        { studentId: await profileId('asha@school.test'), status: 'PRESENT' },
      ]).expect(400);
    });

    it('rejects students who are not in the class, and invalid bodies', async () => {
      const other = await createClass(teacher, schoolA.id, 'History 8B');
      await enrolledStudent(other, 'cara@school.test', 'Cara');
      const caraId = await profileId('cara@school.test');
      await save(teacher, today, [{ studentId: caraId, status: 'PRESENT' }]).expect(400);
      await save(teacher, today, [{ studentId: 'nobody', status: 'PRESENT' }]).expect(400);
      await save(teacher, today, [
        { studentId: await profileId('asha@school.test'), status: 'HERE' },
      ]).expect(400);
      await save(teacher, today, []).expect(400);
      expect(await prisma.attendance.count()).toBe(0);
    });
  });

  // ── Access ───────────────────────────────────────────────────────────

  describe('who may see and change attendance', () => {
    it('students, other teachers and other schools get "not found"; admins only view', async () => {
      const ashaId = await profileId('asha@school.test');
      await sheet(asha, undefined, 404);
      await save(asha, today, [{ studentId: ashaId, status: 'PRESENT' }]).expect(404);

      const otherTeacher = await member(schoolA.id, 'other.teacher@school.test', 'TEACHER');
      await sheet(otherTeacher, undefined, 404);
      await save(otherTeacher, today, [{ studentId: ashaId, status: 'PRESENT' }]).expect(404);

      const teacherB = await member(schoolB.id, 'teacher.b@school.test', 'TEACHER');
      await sheet(teacherB, undefined, 404);
      await teacherB.get(url(`/summary?from=${today}&to=${today}`)).expect(404);

      const adminA = await member(schoolA.id, 'admin.a@school.test', 'ADMIN');
      const viewed = await sheet(adminA);
      expect(viewed.canMark).toBe(false);
      await save(adminA, today, [{ studentId: ashaId, status: 'PRESENT' }]).expect(404);
      await adminA.get(url(`/export?from=${today}&to=${today}`)).expect(404);
      const adminB = await member(schoolB.id, 'admin.b@school.test', 'ADMIN');
      await sheet(adminB, undefined, 404);
      expect(await prisma.attendance.count()).toBe(0);
    });

    it('archived classes are read-only', async () => {
      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      const archived = await sheet(teacher);
      expect(archived.canMark).toBe(false);
      expect(archived.class.archived).toBe(true);
      await save(teacher, today, [
        { studentId: await profileId('asha@school.test'), status: 'PRESENT' },
      ]).expect(409);
    });

    it('requires sign-in', async () => {
      const { default: request } = await import('supertest');
      await request(app.getHttpServer()).get(`/api${url()}`).expect(401);
      await request(app.getHttpServer()).get('/api/me/attendance').expect(401);
    });
  });

  // ── ATT-02 ───────────────────────────────────────────────────────────

  describe('ATT-02: students see only their own attendance', () => {
    it('lists the student’s own records and rate per class', async () => {
      const [ashaId, benId] = [
        await profileId('asha@school.test'),
        await profileId('ben@school.test'),
      ];
      const days = [addDays(today, -3), addDays(today, -2), addDays(today, -1), today];
      const ashaStatuses = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
      for (const [i, day] of days.entries()) {
        await save(teacher, day, [
          { studentId: ashaId, status: ashaStatuses[i], note: i === 2 ? 'Bus strike' : null },
          { studentId: benId, status: 'ABSENT' },
        ]).expect(200);
      }

      const mine = (await asha.get('/me/attendance').expect(200)).body as MyAttendanceResponse;
      expect(mine.classes).toHaveLength(1);
      const [own] = mine.classes;
      expect(own!.class).toEqual({ id: klass.id, name: 'Science 8A' });
      expect(own!.records.map((r) => [r.date, r.status])).toEqual(
        [...days].reverse().map((d, i) => [d, [...ashaStatuses].reverse()[i]]),
      );
      expect(own!.records.find((r) => r.status === 'ABSENT')?.note).toBe('Bus strike');
      // S10-4: present + late = 2 of 3 counted days (excused left out).
      expect(own!.totals).toMatchObject({ attended: 2, counted: 3, excused: 1, rate: 67 });
      expect(JSON.stringify(mine)).not.toContain(benId);

      const bens = (await ben.get('/me/attendance').expect(200)).body as MyAttendanceResponse;
      expect(bens.classes[0]!.totals).toMatchObject({ absent: 4, rate: 0 });
    });

    it('a student removed from the class loses it; the teacher still sees their records', async () => {
      const ashaId = await profileId('asha@school.test');
      await save(teacher, today, [{ studentId: ashaId, status: 'PRESENT' }]).expect(200);
      await prisma.enrollment.updateMany({
        where: { studentId: ashaId, classId: klass.id },
        data: { status: 'REMOVED' },
      });
      expect(
        ((await asha.get('/me/attendance').expect(200)).body as MyAttendanceResponse).classes,
      ).toEqual([]);
      const row = (await sheet(teacher)).rows.find((r) => r.student.id === ashaId);
      expect(row).toMatchObject({ status: 'PRESENT', student: { enrolled: false } });
      // Only current students can be marked.
      await save(teacher, today, [{ studentId: ashaId, status: 'ABSENT' }]).expect(400);
    });
  });

  // ── Summary and export (S10-4, S10-5) ────────────────────────────────

  describe('summary and export', () => {
    it('totals each student over a period', async () => {
      const [ashaId, benId] = [
        await profileId('asha@school.test'),
        await profileId('ben@school.test'),
      ];
      await save(teacher, addDays(today, -1), [
        { studentId: ashaId, status: 'PRESENT' },
        { studentId: benId, status: 'ABSENT' },
      ]).expect(200);
      await save(teacher, today, [{ studentId: ashaId, status: 'LATE' }]).expect(200);
      await save(teacher, addDays(today, -40), [{ studentId: benId, status: 'PRESENT' }]).expect(
        200,
      );

      const from = addDays(today, -7);
      const summary = (await teacher.get(url(`/summary?from=${from}&to=${today}`)).expect(200))
        .body as AttendanceSummaryResponse;
      expect(summary.daysMarked).toBe(2);
      expect(
        summary.rows.map((r) => [r.student.name, r.totals.attended, r.totals.counted]),
      ).toEqual([
        ['Asha', 2, 2],
        ['Ben', 0, 1],
      ]);
      await teacher.get(url(`/summary?from=${today}&to=${from}`)).expect(400);
      await teacher.get(url(`/summary?from=${addDays(today, -400)}&to=${today}`)).expect(400);
      await teacher.get(url('/summary')).expect(400);
    });

    it('exports CSV for the teacher, made safe for spreadsheets, and audits it', async () => {
      const [ashaId, benId] = [
        await profileId('asha@school.test'),
        await profileId('ben@school.test'),
      ];
      await save(teacher, today, [
        { studentId: ashaId, status: 'PRESENT' },
        { studentId: benId, status: 'ABSENT', note: '=HYPERLINK("http://evil")' },
      ]).expect(200);

      const res = await teacher
        .get(url(`/export?from=${addDays(today, -6)}&to=${today}`))
        .expect(200);
      expect(res.headers['content-type']).toMatch(/^text\/csv/);
      expect(res.headers['content-disposition']).toContain(
        `attendance-science-8a-${addDays(today, -6)}-to-${today}.csv`,
      );
      expect(res.headers['cache-control']).toBe('private, no-store');
      const lines = res.text
        .replace(/^\uFEFF/, '')
        .trim()
        .split('\r\n');
      expect(lines).toEqual([
        'Date,Student,Email,Status,Note',
        `${today},Asha,asha@school.test,Present,`,
        `${today},Ben,ben@school.test,Absent,"'=HYPERLINK(""http://evil"")"`,
      ]);
      const audit = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'attendance.export' },
      });
      expect(audit.after).toMatchObject({ rows: 2 });

      await asha.get(url(`/export?from=${today}&to=${today}`)).expect(404);
    });
  });
});
