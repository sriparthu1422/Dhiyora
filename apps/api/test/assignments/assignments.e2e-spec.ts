import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  AssignmentDetail,
  AssignmentFileResponse,
  AssignmentResponse,
  ClassAssignmentsResponse,
  ClassDetail,
  ClassResponse,
  MySubmissionResponse,
  MyInvitationsResponse,
  StudentAssignmentsResponse,
  SubmissionResponse,
  SubmissionsResponse,
  TeacherAssignmentsResponse,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';
import { sampleFiles } from '../files.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const PDF = 'application/pdf';
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const pdfFile = (name = 'answer.pdf') => ({
  content: sampleFiles.pdf(),
  name,
  contentType: PDF,
});

describe('Assignments and submissions — Sprint 8 (integration, real PostgreSQL)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let schoolA: { id: string };
  let schoolB: { id: string };
  let platform: Client;
  let teacher: Client;
  let student: Client;
  let klass: ClassDetail;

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
    student = await enrolledStudent(klass, 'student@school.test');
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

  async function createClass(owner: Client, schoolId: string, name = 'Physics 9B') {
    return (
      (
        await owner
          .post(`/schools/${schoolId}/classes`, { name, joinRequiresApproval: false })
          .expect(201)
      ).body as ClassResponse
    ).class;
  }

  /** A student of the class's school who joins with the code (approval is off for the class). */
  async function enrolledStudent(target: ClassDetail, email: string) {
    const user = await prisma.user.create({ data: { email, name: email.split('@')[0]! } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id, schoolId: target.school.id },
    });
    await prisma.studentProfile.create({ data: { userId: user.id, schoolId: target.school.id } });
    const client = await signIn(app, email);
    await client.post('/enrollments/join', { code: target.manage!.classCode }).expect(201);
    return client;
  }

  async function create(body: object = {}, classId = klass.id, owner = teacher) {
    const res = await owner
      .post(`/classes/${classId}/assignments`, {
        title: 'Essay on light',
        instructions: 'Write 300 words.',
        maxMarks: 10,
        dueAt: inDays(7),
        ...body,
      })
      .expect(201);
    return (res.body as AssignmentResponse).assignment;
  }

  async function published(body: object = {}) {
    const draft = await create(body);
    await teacher.post(`/classes/${klass.id}/assignments/${draft.id}/publish`).expect(200);
    return draft;
  }

  function handIn(
    user: Client,
    assignmentId: string,
    fields: Record<string, string | string[]> = { textAnswer: 'My answer' },
    files: { content: Buffer; name: string; contentType?: string }[] = [],
  ) {
    return user.uploadMany(
      `/classes/${klass.id}/assignments/${assignmentId}/submission`,
      fields,
      files,
    );
  }

  async function detail(user: Client, assignmentId: string, expected = 200) {
    const res = await user.get(`/classes/${klass.id}/assignments/${assignmentId}`).expect(expected);
    return (res.body as AssignmentResponse).assignment;
  }

  async function submissions(user: Client, assignmentId: string) {
    return (
      await user.get(`/classes/${klass.id}/assignments/${assignmentId}/submissions`).expect(200)
    ).body as SubmissionsResponse;
  }

  function grade(
    user: Client,
    assignmentId: string,
    submissionId: string,
    body: { marks: number | null; feedback: string | null; returnToStudent: boolean },
  ) {
    return user.put(
      `/classes/${klass.id}/assignments/${assignmentId}/submissions/${submissionId}/grade`,
      body,
    );
  }

  async function storedPath(fileId: string) {
    const row = await prisma.file.findUniqueOrThrow({ where: { id: fileId } });
    return join(process.env.LOCAL_STORAGE_DIR!, row.storageKey);
  }

  async function exists(path: string) {
    return stat(path).then(
      () => true,
      () => false,
    );
  }

  async function auditActions(): Promise<string[]> {
    return (await prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((l) => l.action);
  }

  // ── ASM-01 ───────────────────────────────────────────────────────────

  describe('ASM-01: create and publish an assignment', () => {
    it('saves a draft, hidden from students until published to the correct class', async () => {
      const draft = await create();
      expect(draft).toMatchObject({
        classId: klass.id,
        title: 'Essay on light',
        status: 'DRAFT',
        maxMarks: 10,
        acceptLateSubmissions: true,
        publishedAt: null,
        viewerRole: 'teach',
        counts: { students: 1, submitted: 0, toReturn: 0, returned: 0 },
      });
      const row = await prisma.assignment.findUniqueOrThrow({ where: { id: draft.id } });
      expect(row.schoolId).toBe(schoolA.id);

      // Students see neither the draft nor its details.
      const before = (await student.get(`/classes/${klass.id}/assignments`).expect(200))
        .body as ClassAssignmentsResponse;
      expect(before).toEqual({ viewerRole: 'student', assignments: [] });
      await detail(student, draft.id, 404);

      const res = await teacher
        .post(`/classes/${klass.id}/assignments/${draft.id}/publish`)
        .expect(200);
      expect((res.body as AssignmentResponse).assignment.status).toBe('PUBLISHED');

      const mine = (await student.get('/me/assignments').expect(200))
        .body as StudentAssignmentsResponse;
      expect(mine.assignments).toHaveLength(1);
      expect(mine.assignments[0]).toMatchObject({
        id: draft.id,
        class: { id: klass.id, name: 'Physics 9B' },
        submission: null,
        closed: false,
      });
      const teaching = (await teacher.get('/me/teaching-assignments').expect(200))
        .body as TeacherAssignmentsResponse;
      expect(teaching.assignments.map((a) => a.id)).toEqual([draft.id]);
      expect(await auditActions()).toEqual(
        expect.arrayContaining(['assignment.create', 'assignment.publish']),
      );
    });

    it('validates due dates, subjects and maximum marks on the server', async () => {
      const post = (body: object) =>
        teacher.post(`/classes/${klass.id}/assignments`, {
          title: 'X',
          maxMarks: 10,
          ...body,
        });
      await post({ dueAt: inDays(-1) }).expect(400);
      await post({ maxMarks: 0 }).expect(400);
      await post({ maxMarks: 10.555 }).expect(400);
      await post({ title: '' }).expect(400);
      const other = await createClass(teacher, schoolA.id, 'Other');
      const subject = (
        await teacher.post(`/classes/${other.id}/subjects`, { name: 'Optics' }).expect(201)
      ).body as { id: string };
      await post({ subjectId: subject.id }).expect(400);
      await post({ dueAt: null }).expect(201);
    });

    it('attaches up to 5 checked files that enrolled students can open', async () => {
      const draft = await create();
      const attach = (file: { content: Buffer; name: string; contentType?: string }) =>
        teacher.upload(`/classes/${klass.id}/assignments/${draft.id}/attachments`, {}, file);

      const first = ((await attach(pdfFile('task.pdf')).expect(201)).body as AssignmentFileResponse)
        .file;
      expect(first).toMatchObject({ fileName: 'task.pdf', kind: 'pdf', viewable: true });
      // No video on assignments (S8-4), and the content must match the name.
      await attach({
        content: sampleFiles.mp4(),
        name: 'clip.mp4',
        contentType: 'video/mp4',
      }).expect(415);
      await attach({ content: sampleFiles.exe(), name: 'task.pdf', contentType: PDF }).expect(415);
      for (let i = 2; i <= 5; i += 1) await attach(pdfFile(`task-${i}.pdf`)).expect(201);
      await attach(pdfFile('task-6.pdf')).expect(409);

      await teacher.post(`/classes/${klass.id}/assignments/${draft.id}/publish`).expect(200);
      const seen = await detail(student, draft.id);
      expect(seen.attachments).toHaveLength(5);
      const redirect = await student
        .get(`/classes/${klass.id}/assignments/${draft.id}/files/${first.id}/view`)
        .expect(302);
      const file = await student.anonymous(redirect.headers.location!).buffer(true).expect(200);
      expect(file.headers['content-disposition']).toMatch(/^inline;/);

      // Removing an attachment removes the stored object.
      const path = await storedPath(first.id);
      await teacher
        .delete(`/classes/${klass.id}/assignments/${draft.id}/attachments/${first.id}`)
        .expect(204);
      expect(await exists(path)).toBe(false);
      await student
        .get(`/classes/${klass.id}/assignments/${draft.id}/files/${first.id}/view`)
        .expect(404);
    });
  });

  // ── ASM-02 ───────────────────────────────────────────────────────────

  describe('ASM-02: hand in an assignment', () => {
    it('saves the answer and files; the teacher sees every student and the counts', async () => {
      const a = await published();
      const other = await enrolledStudent(klass, 'other@school.test');
      const res = await handIn(student, a.id, { textAnswer: ' My answer ' }, [
        pdfFile('page1.pdf'),
        { content: sampleFiles.png(), name: 'diagram.png', contentType: 'image/png' },
      ]).expect(200);
      const { submission } = res.body as MySubmissionResponse;
      expect(submission).toMatchObject({
        status: 'SUBMITTED',
        late: false,
        textAnswer: 'My answer',
        marks: null,
        feedback: null,
      });
      expect(submission.files.map((f) => f.fileName)).toEqual(['page1.pdf', 'diagram.png']);
      const row = await prisma.file.findUniqueOrThrow({ where: { id: submission.files[0]!.id } });
      expect(row).toMatchObject({ purpose: 'SUBMISSION_ATTACHMENT', visibility: 'PRIVATE' });
      expect(row.storageKey).toMatch(
        new RegExp(`^schools/${schoolA.id}/classes/${klass.id}/assignments/${a.id}/submissions/`),
      );

      const list = await submissions(teacher, a.id);
      expect(list.rows.map((r) => [r.student.name, r.submission?.status ?? null])).toEqual([
        ['other', null],
        ['student', 'SUBMITTED'],
      ]);
      expect((await detail(teacher, a.id)).counts).toEqual({
        students: 2,
        submitted: 1,
        toReturn: 1,
        returned: 0,
      });
      // The other student cannot open this student's files.
      await other
        .get(`/classes/${klass.id}/assignments/${a.id}/files/${submission.files[0]!.id}/view`)
        .expect(404);
      // The teacher can.
      await teacher
        .get(`/classes/${klass.id}/assignments/${a.id}/files/${submission.files[0]!.id}/download`)
        .expect(302);
      expect(await auditActions()).toContain('submission.submit');
    });

    it('needs an answer or a file, at most 5 files, and checked file types', async () => {
      const a = await published();
      await handIn(student, a.id, { textAnswer: '   ' }).expect(400);
      const six = Array.from({ length: 6 }, (_, i) => pdfFile(`p${i}.pdf`));
      await handIn(student, a.id, {}, six).expect(400);
      await handIn(student, a.id, {}, [
        { content: sampleFiles.html(), name: 'answer.pdf', contentType: PDF },
      ]).expect(415);
      await handIn(student, a.id, {}, [
        { content: sampleFiles.webm(), name: 'answer.webm', contentType: 'video/webm' },
      ]).expect(415);
      expect(await prisma.submission.count()).toBe(0);
      expect(await prisma.file.count({ where: { purpose: 'SUBMISSION_ATTACHMENT' } })).toBe(0);
    });

    it('S8-3: hands in again until review starts, keeping and removing chosen files', async () => {
      const a = await published();
      const first = (
        (await handIn(student, a.id, {}, [pdfFile('a.pdf'), pdfFile('b.pdf')]).expect(200))
          .body as MySubmissionResponse
      ).submission;
      const [keep, drop] = first.files;
      const dropPath = await storedPath(drop!.id);

      const again = (
        (
          await handIn(student, a.id, { textAnswer: 'Added text', keepFileIds: keep!.id }, [
            pdfFile('c.pdf'),
          ]).expect(200)
        ).body as MySubmissionResponse
      ).submission;
      expect(again.id).toBe(first.id);
      expect(again.textAnswer).toBe('Added text');
      expect(again.files.map((f) => f.fileName)).toEqual(['a.pdf', 'c.pdf']);
      expect(await exists(dropPath)).toBe(false);
      expect(await auditActions()).toContain('submission.resubmit');

      // A file that is not part of this submission cannot be "kept".
      await handIn(student, a.id, { textAnswer: 'x', keepFileIds: 'not-a-file' }).expect(400);

      // Once the teacher starts reviewing, the work can no longer be changed.
      await grade(teacher, a.id, first.id, {
        marks: null,
        feedback: 'Looking at it',
        returnToStudent: false,
      }).expect(200);
      const locked = await handIn(student, a.id, { textAnswer: 'Changed' }).expect(409);
      expect((locked.body as { message: string }).message).toMatch(/started reviewing/);
    });

    it('ignores statuses and marks sent by the browser', async () => {
      const a = await published();
      const res = await handIn(student, a.id, {
        textAnswer: 'Mine',
        status: 'RETURNED',
        marks: '10',
      }).expect(200);
      expect((res.body as MySubmissionResponse).submission).toMatchObject({
        status: 'SUBMITTED',
        marks: null,
      });
    });
  });

  // ── ASM-03 ───────────────────────────────────────────────────────────

  describe('ASM-03: late submission', () => {
    it('marks work handed in after the due date as late, by the server clock', async () => {
      const a = await published();
      await prisma.assignment.update({
        where: { id: a.id },
        data: { dueAt: new Date(Date.now() - 60_000) },
      });
      const { submission } = (await handIn(student, a.id).expect(200)).body as MySubmissionResponse;
      expect(submission).toMatchObject({ status: 'LATE', late: true });
      const list = await submissions(teacher, a.id);
      expect(list.rows[0]!.submission).toMatchObject({ status: 'LATE', late: true });

      // The late flag stays when the work is graded and returned.
      await grade(teacher, a.id, submission.id, {
        marks: 6,
        feedback: null,
        returnToStudent: true,
      }).expect(200);
      expect((await detail(student, a.id)).mySubmission).toMatchObject({
        status: 'RETURNED',
        late: true,
      });
    });

    it('S8-2: refuses late work when the assignment does not accept it', async () => {
      const a = await published({ acceptLateSubmissions: false });
      await prisma.assignment.update({
        where: { id: a.id },
        data: { dueAt: new Date(Date.now() - 60_000) },
      });
      expect((await detail(student, a.id)).closed).toBe(true);
      const res = await handIn(student, a.id).expect(409);
      expect((res.body as { message: string }).message).toMatch(/late work is not accepted/);
    });

    it('a hand-in before the due date is on time', async () => {
      const a = await published({ dueAt: inDays(1) });
      const { submission } = (await handIn(student, a.id).expect(200)).body as MySubmissionResponse;
      expect(submission).toMatchObject({ status: 'SUBMITTED', late: false });
    });
  });

  // ── ASM-04 ───────────────────────────────────────────────────────────

  describe('ASM-04: grade a submission', () => {
    async function handedIn() {
      const a = await published();
      const { submission } = (await handIn(student, a.id).expect(200)).body as MySubmissionResponse;
      return { a, submissionId: submission.id };
    }

    it('S8-1: saved marks stay hidden until returned; returning records the result', async () => {
      const { a, submissionId } = await handedIn();
      const saved = (
        (
          await grade(teacher, a.id, submissionId, {
            marks: 8,
            feedback: 'Clear and well argued.',
            returnToStudent: false,
          }).expect(200)
        ).body as SubmissionResponse
      ).submission;
      expect(saved).toMatchObject({
        status: 'GRADED',
        marks: 8,
        feedback: 'Clear and well argued.',
      });
      expect(saved.gradedAt).not.toBeNull();

      // Hidden from the student.
      expect((await detail(student, a.id)).mySubmission).toMatchObject({
        status: 'GRADED',
        marks: null,
        feedback: null,
      });
      expect(await prisma.result.count()).toBe(0);

      await grade(teacher, a.id, submissionId, {
        marks: 8,
        feedback: 'Clear and well argued.',
        returnToStudent: true,
      }).expect(200);
      expect((await detail(student, a.id)).mySubmission).toMatchObject({
        status: 'RETURNED',
        marks: 8,
        feedback: 'Clear and well argued.',
      });
      const mine = (await student.get('/me/assignments').expect(200))
        .body as StudentAssignmentsResponse;
      expect(mine.assignments[0]!.submission).toMatchObject({ status: 'RETURNED', marks: 8 });

      const result = await prisma.result.findUniqueOrThrow({ where: { submissionId } });
      expect(result).toMatchObject({
        source: 'ASSIGNMENT',
        classId: klass.id,
        schoolId: schoolA.id,
      });
      expect(result.marks.toNumber()).toBe(8);
      expect(result.maxMarks.toNumber()).toBe(10);
      expect(result.publishedAt).not.toBeNull();

      // Returned work is updated only by returning it again; the result follows.
      await grade(teacher, a.id, submissionId, {
        marks: 9,
        feedback: null,
        returnToStudent: false,
      }).expect(409);
      await grade(teacher, a.id, submissionId, {
        marks: 9.5,
        feedback: null,
        returnToStudent: true,
      }).expect(200);
      expect(
        (await prisma.result.findUniqueOrThrow({ where: { submissionId } })).marks.toNumber(),
      ).toBe(9.5);
      expect(await prisma.result.count()).toBe(1);
      expect(await auditActions()).toEqual(
        expect.arrayContaining(['submission.grade', 'submission.return']),
      );
    });

    it('keeps marks between 0 and the maximum, and needs marks to return', async () => {
      const { a, submissionId } = await handedIn();
      await grade(teacher, a.id, submissionId, {
        marks: 10.5,
        feedback: null,
        returnToStudent: false,
      }).expect(400);
      await grade(teacher, a.id, submissionId, {
        marks: -1,
        feedback: null,
        returnToStudent: false,
      }).expect(400);
      await grade(teacher, a.id, submissionId, {
        marks: null,
        feedback: 'Good',
        returnToStudent: true,
      }).expect(400);
      const res = await grade(teacher, a.id, submissionId, {
        marks: null,
        feedback: 'Started',
        returnToStudent: false,
      }).expect(200);
      expect((res.body as SubmissionResponse).submission.status).toBe('UNDER_REVIEW');
    });

    it('maximum marks cannot change once work has marks', async () => {
      const { a, submissionId } = await handedIn();
      await teacher.patch(`/classes/${klass.id}/assignments/${a.id}`, { maxMarks: 20 }).expect(200);
      await grade(teacher, a.id, submissionId, {
        marks: 15,
        feedback: null,
        returnToStudent: false,
      }).expect(200);
      await teacher.patch(`/classes/${klass.id}/assignments/${a.id}`, { maxMarks: 30 }).expect(409);
      // Other details can still be edited.
      await teacher
        .patch(`/classes/${klass.id}/assignments/${a.id}`, { title: 'Essay on light (v2)' })
        .expect(200);
    });
  });

  // ── Access and integrity ─────────────────────────────────────────────

  describe('access, tenant isolation and lifecycle rules', () => {
    it('CLS-05: another school sees nothing', async () => {
      const a = await published();
      const { submission } = (await handIn(student, a.id, {}, [pdfFile()]).expect(200))
        .body as MySubmissionResponse;
      const outsiderTeacher = await member(schoolB.id, 'teacher.b@school.test', 'TEACHER');
      const outsiderAdmin = await member(schoolB.id, 'admin.b@school.test', 'ADMIN');
      for (const outsider of [outsiderTeacher, outsiderAdmin]) {
        await outsider.get(`/classes/${klass.id}/assignments`).expect(404);
        await outsider.get(`/classes/${klass.id}/assignments/${a.id}`).expect(404);
        await outsider.get(`/classes/${klass.id}/assignments/${a.id}/submissions`).expect(404);
        await outsider
          .get(`/classes/${klass.id}/assignments/${a.id}/files/${submission.files[0]!.id}/view`)
          .expect(404);
        await outsider
          .post(`/classes/${klass.id}/assignments`, { title: 'X', maxMarks: 5 })
          .expect(404);
        await grade(outsider, a.id, submission.id, {
          marks: 1,
          feedback: null,
          returnToStudent: true,
        }).expect(404);
      }
      expect(
        (
          (await outsiderTeacher.get('/me/teaching-assignments').expect(200))
            .body as TeacherAssignmentsResponse
        ).assignments,
      ).toEqual([]);
    });

    it('students cannot manage, review or grade; teachers cannot hand in', async () => {
      const a = await published();
      const { submission } = (await handIn(student, a.id).expect(200)).body as MySubmissionResponse;
      await student
        .post(`/classes/${klass.id}/assignments`, { title: 'X', maxMarks: 5 })
        .expect(404);
      await student
        .patch(`/classes/${klass.id}/assignments/${a.id}`, { title: 'Hacked' })
        .expect(404);
      await student.post(`/classes/${klass.id}/assignments/${a.id}/unpublish`).expect(404);
      await student.get(`/classes/${klass.id}/assignments/${a.id}/submissions`).expect(404);
      await student
        .get(`/classes/${klass.id}/assignments/${a.id}/submissions/${submission.id}`)
        .expect(404);
      await grade(student, a.id, submission.id, {
        marks: 10,
        feedback: null,
        returnToStudent: true,
      }).expect(404);
      await handIn(teacher, a.id).expect(403);
    });

    it('school administrators view assignments and submissions but cannot change them', async () => {
      const a = await published();
      const { submission } = (await handIn(student, a.id).expect(200)).body as MySubmissionResponse;
      const admin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      expect(
        (
          (await admin.get(`/classes/${klass.id}/assignments`).expect(200))
            .body as ClassAssignmentsResponse
        ).viewerRole,
      ).toBe('administer');
      expect((await submissions(admin, a.id)).rows).toHaveLength(1);
      await admin
        .get(`/classes/${klass.id}/assignments/${a.id}/submissions/${submission.id}`)
        .expect(200);
      await admin.post(`/classes/${klass.id}/assignments`, { title: 'X', maxMarks: 5 }).expect(404);
      await grade(admin, a.id, submission.id, {
        marks: 5,
        feedback: null,
        returnToStudent: true,
      }).expect(404);
    });

    it('a removed student loses access; their work stays for the teacher', async () => {
      const a = await published();
      await handIn(student, a.id).expect(200);
      await prisma.enrollment.updateMany({
        where: { classId: klass.id, student: { user: { email: 'student@school.test' } } },
        data: { status: 'REMOVED' },
      });
      await detail(student, a.id, 404);
      await handIn(student, a.id).expect(404);
      expect(
        ((await student.get('/me/assignments').expect(200)).body as StudentAssignmentsResponse)
          .assignments,
      ).toEqual([]);
      const list = await submissions(teacher, a.id);
      expect(list.rows).toHaveLength(1);
      expect(list.rows[0]).toMatchObject({
        student: { name: 'student', enrolled: false },
        submission: { status: 'SUBMITTED' },
      });
    });

    it('S8-5: unpublish only without hand-ins; only drafts are deleted, with their files', async () => {
      const a = await published();
      await teacher.delete(`/classes/${klass.id}/assignments/${a.id}`).expect(409);
      await handIn(student, a.id).expect(200);
      await teacher.post(`/classes/${klass.id}/assignments/${a.id}/unpublish`).expect(409);

      const b = await published({ title: 'Lab report' });
      await teacher.post(`/classes/${klass.id}/assignments/${b.id}/unpublish`).expect(200);
      await detail(student, b.id, 404);
      const file = (
        (
          await teacher
            .upload(`/classes/${klass.id}/assignments/${b.id}/attachments`, {}, pdfFile())
            .expect(201)
        ).body as AssignmentFileResponse
      ).file;
      const path = await storedPath(file.id);
      await teacher.delete(`/classes/${klass.id}/assignments/${b.id}`).expect(204);
      expect(await prisma.assignment.findUnique({ where: { id: b.id } })).toBeNull();
      expect(await prisma.file.count({ where: { id: file.id } })).toBe(0);
      expect(await exists(path)).toBe(false);
      expect(await auditActions()).toEqual(
        expect.arrayContaining(['assignment.unpublish', 'assignment.delete']),
      );
    });

    it('a draft whose due date has passed must get a new date before publishing', async () => {
      const draft = await create();
      await prisma.assignment.update({
        where: { id: draft.id },
        data: { dueAt: new Date(Date.now() - 60_000) },
      });
      await teacher.post(`/classes/${klass.id}/assignments/${draft.id}/publish`).expect(409);
      await teacher
        .patch(`/classes/${klass.id}/assignments/${draft.id}`, { dueAt: inDays(2) })
        .expect(200);
      await teacher.post(`/classes/${klass.id}/assignments/${draft.id}/publish`).expect(200);
    });

    it('archived classes are read-only', async () => {
      const a = await published();
      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      await teacher
        .post(`/classes/${klass.id}/assignments`, { title: 'X', maxMarks: 5 })
        .expect(409);
      await handIn(student, a.id).expect(409);
      const seen: AssignmentDetail = await detail(student, a.id);
      expect(seen.class.archived).toBe(true);
    });
  });
});
