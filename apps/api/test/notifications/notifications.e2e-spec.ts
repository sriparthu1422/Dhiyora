import type {
  AssignmentResponse,
  AttemptResponse,
  ClassDetail,
  ClassResponse,
  MyInvitationsResponse,
  NotificationsResponse,
  NotificationView,
  QuizResponse,
  SubmissionsResponse,
  UnreadCountResponse,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { seedDatabase } from '../../src/database/seed.js';
import { DomainEvents } from '../../src/events/domain-events.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { createTestApp } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

describe('Notifications — Sprint 10 (integration, real PostgreSQL and Redis)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let jobs: JobsService;
  let events: DomainEvents;
  let schoolA: { id: string };
  let platform: Client;
  let teacher: Client;
  let asha: Client;
  let ben: Client;
  let klass: ClassDetail;

  beforeAll(async () => {
    prisma = createTestPrisma();
    ({ app } = await createTestApp());
    jobs = app.get(JobsService);
    events = app.get(DomainEvents);
  });

  beforeEach(async () => {
    await settle();
    await resetDatabase(prisma);
    await seedDatabase(prisma, { adminEmail: PLATFORM_ADMIN });
    schoolA = await createSchool(prisma, 'School A');
    platform = await signIn(app, PLATFORM_ADMIN);
    teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
    klass = await createClass(teacher, schoolA.id);
    asha = await enrolledStudent(klass, 'asha@school.test', 'Asha');
    ben = await enrolledStudent(klass, 'ben@school.test', 'Ben');
  });

  afterAll(async () => {
    await settle();
    await app.close();
    await prisma.$disconnect();
  });

  // ── Helpers ──────────────────────────────────────────────────────────

  /** Waits for event listeners, then for the background jobs they queued. */
  async function settle() {
    await events.settled();
    await jobs.idle();
  }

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

  const assignmentUrl = (id = '') => `/classes/${klass.id}/assignments${id ? `/${id}` : ''}`;

  async function publishAssignment(body: object = {}) {
    const res = await teacher
      .post(assignmentUrl(), {
        title: 'Plant cells',
        instructions: 'Label the diagram.',
        maxMarks: 10,
        dueAt: inHours(72),
        ...body,
      })
      .expect(201);
    const { assignment } = res.body as AssignmentResponse;
    await teacher.post(`${assignmentUrl(assignment.id)}/publish`).expect(200);
    return assignment;
  }

  async function notifications(user: Client, query = '') {
    return (await user.get(`/notifications${query}`).expect(200)).body as NotificationsResponse;
  }

  async function unread(user: Client) {
    return ((await user.get('/notifications/unread-count').expect(200)).body as UnreadCountResponse)
      .count;
  }

  async function publishQuiz() {
    const quizUrl = `/classes/${klass.id}/quizzes`;
    const { quiz } = (
      await teacher.post(quizUrl, { title: 'Cells quiz', closesAt: inHours(48) }).expect(201)
    ).body as QuizResponse;
    await teacher
      .post(`${quizUrl}/${quiz.id}/questions`, {
        type: 'TRUE_FALSE',
        prompt: 'Cells have walls.',
        marks: 1,
        correctAnswer: true,
      })
      .expect(201);
    await teacher.post(`${quizUrl}/${quiz.id}/publish`).expect(200);
    return quiz;
  }

  // ── NOT-01 ───────────────────────────────────────────────────────────

  describe('NOT-01: notifications reach the intended recipients', () => {
    it('a published assignment notifies every student of the class once, and nobody else', async () => {
      const other = await createClass(teacher, schoolA.id, 'History 8B');
      const cara = await enrolledStudent(other, 'cara@school.test', 'Cara');
      const assignment = await publishAssignment();
      await settle();

      for (const student of [asha, ben]) {
        const { notifications: list, unreadCount } = await notifications(student);
        expect(unreadCount).toBe(1);
        expect(list).toEqual([
          expect.objectContaining<Partial<NotificationView>>({
            type: 'ASSIGNMENT_PUBLISHED',
            title: 'New assignment: Plant cells',
            message: 'Science 8A',
            link: `/student/classes/${klass.id}/assignments/${assignment.id}`,
            readAt: null,
          }),
        ]);
      }
      expect((await notifications(cara)).notifications).toEqual([]);
      expect((await notifications(teacher)).notifications).toEqual([]);

      // Back to draft and published again: no second notification (S10-7).
      await teacher.post(`${assignmentUrl(assignment.id)}/unpublish`).expect(200);
      await teacher.post(`${assignmentUrl(assignment.id)}/publish`).expect(200);
      await settle();
      expect(await unread(asha)).toBe(1);
      expect(await prisma.notification.count()).toBe(2);
    });

    it('a published quiz notifies the class with its closing time', async () => {
      const quiz = await publishQuiz();
      await settle();
      const [first] = (await notifications(asha)).notifications;
      expect(first).toMatchObject({
        type: 'QUIZ_PUBLISHED',
        title: 'New quiz: Cells quiz',
        link: `/student/classes/${klass.id}/quizzes/${quiz.id}`,
      });
      expect(first!.dueAt).not.toBeNull();
    });

    it('returned work notifies only that student', async () => {
      const assignment = await publishAssignment();
      await asha
        .uploadMany(`${assignmentUrl(assignment.id)}/submission`, { textAnswer: 'Done' })
        .expect(200);
      const { rows } = (
        await teacher.get(`${assignmentUrl(assignment.id)}/submissions`).expect(200)
      ).body as SubmissionsResponse;
      const submission = rows.find((r) => r.submission)!.submission!;
      await teacher
        .put(`${assignmentUrl(assignment.id)}/submissions/${submission.id}/grade`, {
          marks: 8,
          feedback: 'Good',
          returnToStudent: false,
        })
        .expect(200);
      await settle();
      // Saving a grade without returning it tells the student nothing (S8-1).
      expect((await notifications(asha)).notifications.map((n) => n.type)).toEqual([
        'ASSIGNMENT_PUBLISHED',
      ]);

      await teacher
        .put(`${assignmentUrl(assignment.id)}/submissions/${submission.id}/grade`, {
          marks: 8,
          feedback: 'Good',
          returnToStudent: true,
        })
        .expect(200);
      await settle();
      const [latest] = (await notifications(asha)).notifications;
      expect(latest).toMatchObject({
        type: 'ASSIGNMENT_GRADED',
        title: 'Work returned: Plant cells',
        link: `/student/classes/${klass.id}/assignments/${assignment.id}`,
      });
      expect((await notifications(ben)).notifications.map((n) => n.type)).toEqual([
        'ASSIGNMENT_PUBLISHED',
      ]);
    });

    it('S10-6: the sweep reminds students who have not handed in work due within 24 hours, once', async () => {
      const soon = await publishAssignment({ title: 'Due soon', dueAt: inHours(5) });
      await publishAssignment({ title: 'Due later', dueAt: inHours(72) });
      await ben
        .uploadMany(`${assignmentUrl(soon.id)}/submission`, { textAnswer: 'Done' })
        .expect(200);
      await settle();

      await jobs.runNow('sweep', {});
      await jobs.runNow('sweep', {});
      const reminders = await prisma.notification.findMany({
        where: { type: 'ASSIGNMENT_DUE_SOON' },
        include: { user: { select: { email: true } } },
      });
      expect(reminders.map((r) => r.user.email)).toEqual(['asha@school.test']);
      const [reminder] = (await notifications(asha)).notifications;
      expect(reminder).toMatchObject({
        title: 'Due soon: Due soon',
        message: 'Science 8A · You haven’t handed it in yet.',
      });

      // A new due date is a new reminder.
      await teacher.patch(assignmentUrl(soon.id), { dueAt: inHours(10) }).expect(200);
      await jobs.runNow('sweep', {});
      expect(await prisma.notification.count({ where: { type: 'ASSIGNMENT_DUE_SOON' } })).toBe(2);
    });

    it('S10-7: the sweep submits quiz attempts whose time has run out', async () => {
      const quiz = await publishQuiz();
      const { attempt } = (
        await asha.post(`/classes/${klass.id}/quizzes/${quiz.id}/attempts`).expect(201)
      ).body as AttemptResponse;
      await prisma.quizAttempt.update({
        where: { id: attempt.id },
        data: { startedAt: new Date(Date.now() - 3 * 86_400_000) },
      });
      await prisma.quiz.update({
        where: { id: quiz.id },
        data: { timeLimitSeconds: 600 },
      });
      await jobs.runNow('sweep', {});
      const stored = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
      expect(stored.status).toBe('GRADED');
      expect(
        await prisma.auditLog.count({
          where: { action: 'quiz.attempt.autosubmit', actorId: null },
        }),
      ).toBe(1);
    });
  });

  // ── NOT-02 ───────────────────────────────────────────────────────────

  describe('NOT-02: read status is saved', () => {
    it('marks one and then all as read, and keeps it', async () => {
      await publishAssignment({ title: 'First' });
      await publishAssignment({ title: 'Second' });
      await publishQuiz();
      await settle();

      const { notifications: list } = await notifications(asha);
      expect(list.map((n) => n.title)).toEqual([
        'New quiz: Cells quiz',
        'New assignment: Second',
        'New assignment: First',
      ]);
      expect(await unread(asha)).toBe(3);

      const read = (await asha.post(`/notifications/${list[1]!.id}/read`).expect(200)).body as {
        notification: NotificationView;
      };
      expect(read.notification.readAt).not.toBeNull();
      // Again: still read, same time.
      const again = (await asha.post(`/notifications/${list[1]!.id}/read`).expect(200)).body as {
        notification: NotificationView;
      };
      expect(again.notification.readAt).toBe(read.notification.readAt);
      expect(await unread(asha)).toBe(2);

      expect((await asha.post('/notifications/read-all').expect(200)).body).toEqual({ updated: 2 });
      expect(await unread(asha)).toBe(0);
      expect(await unread(ben)).toBe(3); // Ben's are his own
      const stored = await prisma.notification.findMany({
        where: { user: { email: 'asha@school.test' } },
      });
      expect(stored.every((n) => n.readAt !== null)).toBe(true);
    });

    it('pages from newest to oldest', async () => {
      for (const title of ['One', 'Two', 'Three']) await publishAssignment({ title });
      await settle();
      const first = await notifications(asha, '?limit=2');
      expect(first.notifications.map((n) => n.title)).toEqual([
        'New assignment: Three',
        'New assignment: Two',
      ]);
      expect(first.nextCursor).toBe(first.notifications[1]!.id);
      const second = await notifications(asha, `?limit=2&before=${first.nextCursor}`);
      expect(second.notifications.map((n) => n.title)).toEqual(['New assignment: One']);
      expect(second.nextCursor).toBeNull();
      await asha.get('/notifications?limit=500').expect(400);
    });

    it('nobody can read or mark another user’s notifications', async () => {
      await publishAssignment();
      await settle();
      const [bens] = (await notifications(ben)).notifications;
      await asha.post(`/notifications/${bens!.id}/read`).expect(404);
      await asha.get(`/notifications?before=${bens!.id}`).expect(404);
      await teacher.post(`/notifications/${bens!.id}/read`).expect(404);
      expect(await unread(ben)).toBe(1);

      const { default: request } = await import('supertest');
      await request(app.getHttpServer()).get('/api/notifications').expect(401);
      await request(app.getHttpServer()).get('/api/notifications/unread-count').expect(401);
    });
  });
});
