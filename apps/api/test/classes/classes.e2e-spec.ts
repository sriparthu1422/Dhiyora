import type {
  ClassDetail,
  ClassEnrollment,
  ClassResponse,
  ClassSummary,
  MyEnrollment,
  MyInvitationsResponse,
  SchoolSummary,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { INVALID_CODE_MESSAGE } from '../../src/classes/enrollments.service.js';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';

describe('School and class management — Sprint 6 (integration, real PostgreSQL)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let schoolA: { id: string; code: string };
  let schoolB: { id: string; code: string };
  let platform: Client;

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
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  // ── Helpers ──────────────────────────────────────────────────────────

  /** Invites `email` to the school with `role` (as the platform admin) and accepts it. */
  async function member(schoolId: string, email: string, role: 'ADMIN' | 'TEACHER') {
    await platform.post(`/schools/${schoolId}/invitations`, { email, role }).expect(201);
    const user = await signIn(app, email);
    const { invitations } = (await user.get('/me/invitations').expect(200))
      .body as MyInvitationsResponse;
    await user.post(`/me/invitations/${invitations[0]!.id}/accept`).expect(204);
    return user;
  }

  /** A user who already holds the STUDENT role in the school (as after an earlier approval). */
  async function existingStudent(schoolId: string, email: string) {
    const user = await prisma.user.create({ data: { email, name: email.split('@')[0]! } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId } });
    await prisma.studentProfile.create({ data: { userId: user.id, schoolId } });
    return signIn(app, email);
  }

  async function createClass(
    teacher: Client,
    schoolId: string,
    body: object = { name: 'Mathematics 10A' },
  ): Promise<ClassDetail> {
    return (
      (await teacher.post(`/schools/${schoolId}/classes`, body).expect(201)).body as ClassResponse
    ).class;
  }

  async function join(student: Client, code: string, expected = 201): Promise<MyEnrollment> {
    const res = await student.post('/enrollments/join', { code }).expect(expected);
    return (res.body as { enrollment: MyEnrollment }).enrollment;
  }

  async function enrollments(teacher: Client, classId: string, status?: string) {
    const query = status ? `?status=${status}` : '';
    return (
      (await teacher.get(`/classes/${classId}/enrollments${query}`).expect(200)).body as {
        enrollments: ClassEnrollment[];
      }
    ).enrollments;
  }

  async function auditActions(): Promise<string[]> {
    return (await prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((l) => l.action);
  }

  // ── Schools ──────────────────────────────────────────────────────────

  describe('SCH-01: create school', () => {
    it('the platform administrator creates a school, which is listed with counts', async () => {
      const res = await platform
        .post('/schools', { name: ' Greenfield High ', code: 'Greenfield-High' })
        .expect(201);
      expect(res.body).toMatchObject({
        name: 'Greenfield High',
        code: 'greenfield-high',
        status: 'ACTIVE',
        counts: { teachers: 0, students: 0, classes: 0 },
      });
      const created = res.body as SchoolSummary;
      expect(await prisma.school.findUnique({ where: { id: created.id } })).not.toBeNull();

      const { schools } = (await platform.get('/schools').expect(200)).body as {
        schools: SchoolSummary[];
      };
      expect(schools.map((s) => s.name)).toEqual(['Greenfield High', 'School A', 'School B']);
      expect(await auditActions()).toContain('school.create');
    });

    it('rejects a duplicate code (409) and an invalid code (400)', async () => {
      await platform.post('/schools', { name: 'One', code: 'same-code' }).expect(201);
      await platform.post('/schools', { name: 'Two', code: 'same-code' }).expect(409);
      await platform.post('/schools', { name: 'Three', code: 'has space' }).expect(400);
    });

    it('only the platform administrator can create schools', async () => {
      const schoolAdmin = await member(schoolA.id, 'head@school.test', 'ADMIN');
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      await schoolAdmin.post('/schools', { name: 'Mine', code: 'mine' }).expect(403);
      await teacher.post('/schools', { name: 'Mine', code: 'mine' }).expect(403);
      expect(await prisma.school.count()).toBe(2);
    });

    it('a school administrator sees only their own school; teachers cannot list schools', async () => {
      const schoolAdmin = await member(schoolA.id, 'head@school.test', 'ADMIN');
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      await existingStudent(schoolA.id, 'student@school.test');
      const { schools } = (await schoolAdmin.get('/schools').expect(200)).body as {
        schools: SchoolSummary[];
      };
      expect(schools).toHaveLength(1);
      expect(schools[0]).toMatchObject({
        id: schoolA.id,
        counts: { teachers: 1, students: 1, classes: 0 },
      });
      await teacher.get('/schools').expect(403);
    });

    it('school administrators list their teachers', async () => {
      const schoolAdmin = await member(schoolA.id, 'head@school.test', 'ADMIN');
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      await createClass(teacher, schoolA.id);
      const res = await schoolAdmin.get(`/schools/${schoolA.id}/teachers`).expect(200);
      expect(res.body).toMatchObject({
        teachers: [{ email: 'teacher@school.test', classCount: 1 }],
      });
      await schoolAdmin.get(`/schools/${schoolB.id}/teachers`).expect(403);
    });
  });

  // ── Classes ──────────────────────────────────────────────────────────

  describe('CLS-01: create class', () => {
    it('links the class to the correct school and teacher', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id, {
        name: ' Physics 11B ',
        description: 'Mechanics and waves',
      });
      expect(klass).toMatchObject({
        name: 'Physics 11B',
        description: 'Mechanics and waves',
        school: { id: schoolA.id, name: 'School A' },
        teacher: { name: 'teacher' },
        archived: false,
        viewerRole: 'teach',
        manage: { joinRequiresApproval: true, codeExpiresAt: null },
      });

      const row = await prisma.class.findUniqueOrThrow({
        where: { id: klass.id },
        include: { teacher: { include: { user: true } } },
      });
      expect(row.schoolId).toBe(schoolA.id);
      expect(row.teacher.schoolId).toBe(schoolA.id);
      expect(row.teacher.user.email).toBe('teacher@school.test');

      const { classes } = (await teacher.get('/me/teaching-classes').expect(200)).body as {
        classes: ClassSummary[];
      };
      expect(classes.map((c) => c.id)).toEqual([klass.id]);
      expect(await auditActions()).toContain('class.create');
    });

    it('teachers cannot create classes in another school; students and admins cannot create classes', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const schoolAdmin = await member(schoolA.id, 'head@school.test', 'ADMIN');
      const student = await existingStudent(schoolA.id, 'student@school.test');
      await teacher.post(`/schools/${schoolB.id}/classes`, { name: 'X' }).expect(403);
      await student.post(`/schools/${schoolA.id}/classes`, { name: 'X' }).expect(403);
      await schoolAdmin.post(`/schools/${schoolA.id}/classes`, { name: 'X' }).expect(403);
      await platform.post(`/schools/${schoolA.id}/classes`, { name: 'X' }).expect(403);
      await teacher.post(`/schools/${schoolA.id}/classes`, { name: '  ' }).expect(400);
      expect(await prisma.class.count()).toBe(0);
    });

    it('the teacher edits the class; archived classes cannot be changed until restored', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const updated = await teacher
        .patch(`/classes/${klass.id}`, {
          name: 'Maths 10A',
          description: '',
          joinRequiresApproval: false,
        })
        .expect(200);
      expect((updated.body as ClassResponse).class).toMatchObject({
        name: 'Maths 10A',
        description: null,
        manage: { joinRequiresApproval: false },
      });

      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      await teacher.patch(`/classes/${klass.id}`, { name: 'Again' }).expect(409);
      await teacher.post(`/classes/${klass.id}/subjects`, { name: 'Algebra' }).expect(409);
      const restored = await teacher.post(`/classes/${klass.id}/restore`).expect(200);
      expect((restored.body as ClassResponse).class.archived).toBe(false);
      await teacher.patch(`/classes/${klass.id}`, { name: 'Again' }).expect(200);
    });
  });

  describe('CLS-02: class codes', () => {
    it('generates a unique 8-character code for every class', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const codes = new Set<string>();
      for (let i = 0; i < 15; i += 1) {
        const klass = await createClass(teacher, schoolA.id, { name: `Class ${i}` });
        expect(klass.manage?.classCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
        codes.add(klass.manage!.classCode);
      }
      expect(codes.size).toBe(15);
    });

    it('rotating the code stops the old code at once', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const oldCode = klass.manage!.classCode;
      const rotated = (
        (await teacher.post(`/classes/${klass.id}/code/rotate`).expect(200)).body as ClassResponse
      ).class;
      const newCode = rotated.manage!.classCode;
      expect(newCode).not.toBe(oldCode);

      const student = await signIn(app, 'new.student@school.test');
      const res = await student.post('/enrollments/join', { code: oldCode }).expect(404);
      expect(res.body).toMatchObject({ message: INVALID_CODE_MESSAGE });
      await join(student, newCode);
      const actions = await auditActions();
      expect(actions).toContain('class.code.rotate');
      // The code itself is never written to the audit log.
      const logs = JSON.stringify(await prisma.auditLog.findMany());
      expect(logs).not.toContain(oldCode);
      expect(logs).not.toContain(newCode);
    });

    it('a code can be given an expiry date; it must be in the future', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      await teacher
        .patch(`/classes/${klass.id}`, {
          codeExpiresAt: new Date(Date.now() - 60_000).toISOString(),
        })
        .expect(400);
      const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
      const res = await teacher
        .patch(`/classes/${klass.id}`, { codeExpiresAt: future })
        .expect(200);
      expect((res.body as ClassResponse).class.manage?.codeExpiresAt).toBe(future);

      // Once the expiry has passed, the code is rejected like any invalid code.
      await prisma.class.update({
        where: { id: klass.id },
        data: { codeExpiresAt: new Date(Date.now() - 1000) },
      });
      const student = await signIn(app, 'late@school.test');
      const rejected = await student
        .post('/enrollments/join', { code: klass.manage!.classCode })
        .expect(404);
      expect(rejected.body).toMatchObject({ message: INVALID_CODE_MESSAGE });
    });
  });

  // ── Enrollment ───────────────────────────────────────────────────────

  describe('CLS-03: join class', () => {
    it('a new student asks to join; the teacher approves; the student gets the role and sees the class', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      await teacher.post(`/classes/${klass.id}/subjects`, { name: 'Algebra' }).expect(201);

      const student = await signIn(app, 'ravi@school.test', 'Ravi');
      const requested = await join(student, klass.manage!.classCode.toLowerCase());
      expect(requested).toMatchObject({
        status: 'PENDING',
        class: { id: klass.id, name: 'Mathematics 10A', school: { id: schoolA.id }, subjects: [] },
      });
      // S6-2: no access to the school until the teacher approves.
      expect(await student.roles()).toEqual([]);
      await student.get(`/classes/${klass.id}`).expect(404);
      expect((await student.get('/me/profile').expect(200)).body).toMatchObject({
        profile: { studentProfiles: [] },
      });

      const pending = await enrollments(teacher, klass.id, 'PENDING');
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({ student: { email: 'ravi@school.test', name: 'Ravi' } });
      await teacher.post(`/classes/${klass.id}/enrollments/${pending[0]!.id}/approve`).expect(204);

      expect(await student.roles()).toEqual([{ role: 'STUDENT', schoolId: schoolA.id }]);
      const view = ((await student.get(`/classes/${klass.id}`).expect(200)).body as ClassResponse)
        .class;
      expect(view).toMatchObject({ viewerRole: 'student', manage: null });
      expect(view.subjects.map((s) => s.name)).toEqual(['Algebra']);
      const mine = (await student.get('/me/enrollments').expect(200)).body as {
        enrollments: MyEnrollment[];
      };
      expect(mine.enrollments[0]).toMatchObject({ status: 'ACTIVE' });
      expect(mine.enrollments[0]!.class.subjects.map((s) => s.name)).toEqual(['Algebra']);

      const actions = await auditActions();
      expect(actions).toEqual(
        expect.arrayContaining(['enrollment.request', 'enrollment.approve', 'role.grant']),
      );
    });

    it('S6-3: with approval off, a student already in the school joins at once; a new student still waits', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id, {
        name: 'Open class',
        joinRequiresApproval: false,
      });
      const known = await existingStudent(schoolA.id, 'known@school.test');
      expect((await join(known, klass.manage!.classCode)).status).toBe('ACTIVE');

      const stranger = await signIn(app, 'stranger@school.test');
      expect((await join(stranger, klass.manage!.classCode)).status).toBe('PENDING');
      expect(await stranger.roles()).toEqual([]);
    });

    it('prevents duplicate enrollment', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const student = await signIn(app, 'dup@school.test');
      await join(student, klass.manage!.classCode);
      const again = await student
        .post('/enrollments/join', { code: klass.manage!.classCode })
        .expect(409);
      expect(again.body).toMatchObject({ message: 'You have already asked to join this class' });

      const [request] = await enrollments(teacher, klass.id);
      await teacher.post(`/classes/${klass.id}/enrollments/${request!.id}/approve`).expect(204);
      await student.post('/enrollments/join', { code: klass.manage!.classCode }).expect(409);
      expect(await prisma.enrollment.count({ where: { classId: klass.id } })).toBe(1);
    });

    it('the teacher of a class cannot join it as a student', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      await teacher.post('/enrollments/join', { code: klass.manage!.classCode }).expect(409);
    });
  });

  describe('CLS-04: unauthorized enrollment', () => {
    it('rejects unknown, archived and malformed codes without saying which', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const student = await signIn(app, 'probe@school.test');

      const unknown = await student.post('/enrollments/join', { code: 'ZZZZ-ZZZZ' }).expect(404);
      expect(unknown.body).toMatchObject({ message: INVALID_CODE_MESSAGE });

      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      const archived = await student
        .post('/enrollments/join', { code: klass.manage!.classCode })
        .expect(404);
      expect(archived.body).toMatchObject({ message: INVALID_CODE_MESSAGE });

      await student.post('/enrollments/join', { code: 'abc' }).expect(400);
      await student.post('/enrollments/join', { code: "ABCD'; --" }).expect(400);
      expect(await prisma.enrollment.count()).toBe(0);
    });

    it('limits code attempts to 10 per minute per client (429)', async () => {
      const student = await signIn(app, 'guesser@school.test');
      for (let i = 0; i < 10; i += 1) {
        await student.post('/enrollments/join', { code: 'ZZZZZZZZ' }).expect(404);
      }
      await student.post('/enrollments/join', { code: 'ZZZZZZZZ' }).expect(429);
      // S12-4: the limit belongs to the account, so moving to another address does not reset it.
      await student
        .post('/enrollments/join', { code: 'ZZZZZZZZ' })
        .set('X-Forwarded-For', '10.77.0.1')
        .expect(429);
    });

    it('S12-4: students sharing one address (a school lab) each have their own code limit', async () => {
      const lab = '10.88.0.1';
      const first = await signIn(app, 'lab.one@school.test', 'Lab One', lab);
      const second = await signIn(app, 'lab.two@school.test', 'Lab Two', lab);
      for (let i = 0; i < 10; i += 1) {
        await first.post('/enrollments/join', { code: 'ZZZZZZZZ' }).expect(404);
      }
      await first.post('/enrollments/join', { code: 'ZZZZZZZZ' }).expect(429);
      await second.post('/enrollments/join', { code: 'ZZZZZZZZ' }).expect(404);
    });

    it('S6-5: a removed student can ask again, but always needs approval', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id, {
        name: 'Open',
        joinRequiresApproval: false,
      });
      const student = await existingStudent(schoolA.id, 'removed@school.test');
      expect((await join(student, klass.manage!.classCode)).status).toBe('ACTIVE');

      const [active] = await enrollments(teacher, klass.id, 'ACTIVE');
      await teacher.post(`/classes/${klass.id}/enrollments/${active!.id}/remove`).expect(204);
      await student.get(`/classes/${klass.id}`).expect(404);

      const again = await join(student, klass.manage!.classCode);
      expect(again.status).toBe('PENDING');
      expect(await auditActions()).toContain('enrollment.remove');
    });

    it('a rejected request can be made again (pending)', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const student = await signIn(app, 'rejected@school.test');
      await join(student, klass.manage!.classCode);
      const [request] = await enrollments(teacher, klass.id);
      await teacher.post(`/classes/${klass.id}/enrollments/${request!.id}/reject`).expect(204);
      await teacher.post(`/classes/${klass.id}/enrollments/${request!.id}/approve`).expect(409);
      expect(await student.roles()).toEqual([]);
      expect((await join(student, klass.manage!.classCode)).status).toBe('PENDING');
    });

    it('S6-4: an unanswered request expires after 14 days and cannot be approved', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const student = await signIn(app, 'slow@school.test');
      const requested = await join(student, klass.manage!.classCode);
      const days = (Date.parse(requested.expiresAt!) - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(13.9);
      expect(days).toBeLessThanOrEqual(14);

      await prisma.enrollment.update({
        where: { id: requested.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await teacher.post(`/classes/${klass.id}/enrollments/${requested.id}/approve`).expect(410);
      expect((await enrollments(teacher, klass.id))[0]).toMatchObject({ status: 'EXPIRED' });
      expect(await student.roles()).toEqual([]);
      expect((await join(student, klass.manage!.classCode)).status).toBe('PENDING');
    });
  });

  // ── Tenant isolation ─────────────────────────────────────────────────

  describe('CLS-05: tenant isolation', () => {
    it('teachers and administrators of another school cannot see or change the class (404)', async () => {
      const teacherA = await member(schoolA.id, 'a.teacher@school.test', 'TEACHER');
      const teacherB = await member(schoolB.id, 'b.teacher@school.test', 'TEACHER');
      const adminB = await member(schoolB.id, 'b.head@school.test', 'ADMIN');
      const klass = await createClass(teacherA, schoolA.id);
      const student = await signIn(app, 'kid@school.test');
      const request = await join(student, klass.manage!.classCode);
      const subject = (
        await teacherA.post(`/classes/${klass.id}/subjects`, { name: 'Algebra' }).expect(201)
      ).body as { id: string };

      for (const outsider of [teacherB, adminB]) {
        await outsider.get(`/classes/${klass.id}`).expect(404);
        await outsider.patch(`/classes/${klass.id}`, { name: 'Hacked' }).expect(404);
        await outsider.get(`/classes/${klass.id}/enrollments`).expect(404);
        await outsider.post(`/classes/${klass.id}/enrollments/${request.id}/approve`).expect(404);
        await outsider.post(`/classes/${klass.id}/code/rotate`).expect(404);
        await outsider.post(`/classes/${klass.id}/subjects`, { name: 'X' }).expect(404);
        await outsider.delete(`/classes/${klass.id}/subjects/${subject.id}`).expect(404);
        await outsider.get(`/classes/${klass.id}/invitations`).expect(404);
        await outsider
          .post(`/classes/${klass.id}/invitations`, { email: 'x@school.test' })
          .expect(404);
      }
      await adminB.get(`/schools/${schoolA.id}/classes`).expect(403);
      expect((await prisma.class.findUniqueOrThrow({ where: { id: klass.id } })).name).toBe(
        'Mathematics 10A',
      );
      expect(
        (await prisma.enrollment.findUniqueOrThrow({ where: { id: request.id } })).status,
      ).toBe('PENDING');
    });

    it('another teacher in the same school cannot manage the class', async () => {
      const owner = await member(schoolA.id, 'owner@school.test', 'TEACHER');
      const colleague = await member(schoolA.id, 'colleague@school.test', 'TEACHER');
      const klass = await createClass(owner, schoolA.id);
      await colleague.get(`/classes/${klass.id}`).expect(404);
      await colleague.patch(`/classes/${klass.id}`, { name: 'Mine now' }).expect(404);
      const { classes } = (await colleague.get('/me/teaching-classes').expect(200)).body as {
        classes: ClassSummary[];
      };
      expect(classes).toEqual([]);
    });

    it('an enrollment of one class cannot be decided through another class', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const classOne = await createClass(teacher, schoolA.id, { name: 'One' });
      const classTwo = await createClass(teacher, schoolA.id, { name: 'Two' });
      const student = await signIn(app, 'kid@school.test');
      const request = await join(student, classOne.manage!.classCode);
      await teacher.post(`/classes/${classTwo.id}/enrollments/${request.id}/approve`).expect(404);
    });

    it('school administrators view their school’s classes read-only', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const adminA = await member(schoolA.id, 'head@school.test', 'ADMIN');
      const klass = await createClass(teacher, schoolA.id);

      const { classes } = (await adminA.get(`/schools/${schoolA.id}/classes`).expect(200)).body as {
        classes: ClassSummary[];
      };
      expect(classes).toHaveLength(1);
      expect(classes[0]).toMatchObject({ id: klass.id, teacher: { name: 'teacher' } });

      const view = ((await adminA.get(`/classes/${klass.id}`).expect(200)).body as ClassResponse)
        .class;
      expect(view.viewerRole).toBe('administer');
      await adminA.get(`/classes/${klass.id}/enrollments`).expect(200);
      await adminA.patch(`/classes/${klass.id}`, { name: 'Changed' }).expect(404);
      await adminA.post(`/classes/${klass.id}/code/rotate`).expect(404);
    });

    it('a student sees only their own classes and cannot read the class code', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id, {
        name: 'Open',
        joinRequiresApproval: false,
      });
      const other = await createClass(teacher, schoolA.id, { name: 'Other' });
      const student = await existingStudent(schoolA.id, 'kid@school.test');
      await join(student, klass.manage!.classCode);

      const view = ((await student.get(`/classes/${klass.id}`).expect(200)).body as ClassResponse)
        .class;
      expect(view.manage).toBeNull();
      expect(JSON.stringify(view)).not.toContain(klass.manage!.classCode);
      await student.get(`/classes/${other.id}`).expect(404);
      await student.get(`/classes/${klass.id}/enrollments`).expect(404);
      await student.patch(`/classes/${klass.id}`, { name: 'Mine' }).expect(404);
    });

    it('requires a session (401)', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const { default: request } = await import('supertest');
      await request(app.getHttpServer()).get(`/api/classes/${klass.id}`).expect(401);
      await request(app.getHttpServer()).get('/api/me/enrollments').expect(401);
    });
  });

  // ── Subjects ─────────────────────────────────────────────────────────

  describe('subjects', () => {
    it('the teacher adds, renames and removes subjects; names are unique per class', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const algebra = (
        await teacher.post(`/classes/${klass.id}/subjects`, { name: 'Algebra' }).expect(201)
      ).body as { id: string; name: string };
      await teacher.post(`/classes/${klass.id}/subjects`, { name: 'Geometry' }).expect(201);
      await teacher.post(`/classes/${klass.id}/subjects`, { name: 'Algebra' }).expect(409);
      await teacher
        .patch(`/classes/${klass.id}/subjects/${algebra.id}`, { name: 'Geometry' })
        .expect(409);
      await teacher
        .patch(`/classes/${klass.id}/subjects/${algebra.id}`, { name: 'Algebra I' })
        .expect(200);
      await teacher.delete(`/classes/${klass.id}/subjects/${algebra.id}`).expect(204);
      await teacher.delete(`/classes/${klass.id}/subjects/${algebra.id}`).expect(404);

      const view = ((await teacher.get(`/classes/${klass.id}`).expect(200)).body as ClassResponse)
        .class;
      expect(view.subjects.map((s) => s.name)).toEqual(['Geometry']);
    });
  });

  // ── Class invitations ────────────────────────────────────────────────

  describe('class invitations', () => {
    it('a teacher invites a student by email; accepting joins the class and grants the role', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const created = await teacher
        .post(`/classes/${klass.id}/invitations`, { email: 'Asha@School.TEST' })
        .expect(201);
      expect(created.body).toMatchObject({ email: 'asha@school.test', status: 'PENDING' });
      await teacher
        .post(`/classes/${klass.id}/invitations`, { email: 'asha@school.test' })
        .expect(409);

      // The school's invitation list (administrators) holds only school invitations.
      const adminList = (await platform.get(`/schools/${schoolA.id}/invitations`).expect(200))
        .body as {
        invitations: { email: string }[];
      };
      expect(adminList.invitations.map((i) => i.email)).not.toContain('asha@school.test');

      const student = await signIn(app, 'asha@school.test');
      const { invitations } = (await student.get('/me/invitations').expect(200))
        .body as MyInvitationsResponse;
      expect(invitations[0]).toMatchObject({
        role: 'STUDENT',
        class: { id: klass.id, name: 'Mathematics 10A' },
      });
      await student.post(`/me/invitations/${invitations[0]!.id}/accept`).expect(204);
      expect(await student.roles()).toEqual([{ role: 'STUDENT', schoolId: schoolA.id }]);
      await student.get(`/classes/${klass.id}`).expect(200);
      expect((await enrollments(teacher, klass.id, 'ACTIVE'))[0]).toMatchObject({
        student: { email: 'asha@school.test' },
      });

      // Already in the class: no new invitation.
      await teacher
        .post(`/classes/${klass.id}/invitations`, { email: 'asha@school.test' })
        .expect(409);
    });

    it('the teacher revokes a pending class invitation', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      const invitation = (
        await teacher
          .post(`/classes/${klass.id}/invitations`, { email: 'gone@school.test' })
          .expect(201)
      ).body as { id: string };
      await teacher.post(`/classes/${klass.id}/invitations/${invitation.id}/revoke`).expect(204);
      const student = await signIn(app, 'gone@school.test');
      expect((await student.get('/me/invitations').expect(200)).body).toEqual({ invitations: [] });
    });

    it('an invitation to a class that was archived can no longer be accepted', async () => {
      const teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
      const klass = await createClass(teacher, schoolA.id);
      await teacher
        .post(`/classes/${klass.id}/invitations`, { email: 'late@school.test' })
        .expect(201);
      const invitationId = (
        await prisma.invitation.findFirstOrThrow({ where: { classId: klass.id } })
      ).id;
      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      const student = await signIn(app, 'late@school.test');
      expect((await student.get('/me/invitations').expect(200)).body).toEqual({ invitations: [] });
      await student.post(`/me/invitations/${invitationId}/accept`).expect(409);
      expect(await student.roles()).toEqual([]);
    });
  });
});
