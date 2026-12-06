import {
  CLASSROOM_CHAT_TOPIC,
  type ClassDetail,
  type ClassEnrollmentsResponse,
  type ClassResponse,
  type ClassroomMessageResponse,
  type ClassroomMessagesResponse,
  type LiveSessionResponse,
  type MyInvitationsResponse,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { CHAT_RATE_LIMIT } from '../../src/live/live-chat.service.js';
import { createTestApp, drainBackgroundWork } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';
import type { FakeLiveMedia } from '../live-media.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

describe('Classroom chat — Sprint 15 (integration, real PostgreSQL, stand-in LiveKit)', () => {
  let app: NestExpressApplication;
  let media: FakeLiveMedia;
  let prisma: PrismaClient;
  let schoolA: { id: string };
  let schoolB: { id: string };
  let platform: Client;
  let teacher: Client;
  let student: Client;
  let outsider: Client;
  let klass: ClassDetail;

  beforeAll(async () => {
    prisma = createTestPrisma();
    ({ app, media } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    media.reset();
    await seedDatabase(prisma, { adminEmail: PLATFORM_ADMIN });
    schoolA = await createSchool(prisma, 'School A');
    schoolB = await createSchool(prisma, 'School B');
    platform = await signIn(app, PLATFORM_ADMIN);
    teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER', 'Ms Rao');
    klass = await createClass(teacher, schoolA.id);
    student = await enrolledStudent(klass, 'asha@school.test');
    outsider = await studentOf(schoolA.id, 'ben@school.test');
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  // ── Helpers ──────────────────────────────────────────────────────────

  async function member(schoolId: string, email: string, role: 'ADMIN' | 'TEACHER', name?: string) {
    await platform.post(`/schools/${schoolId}/invitations`, { email, role }).expect(201);
    const user = await signIn(app, email, name);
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

  async function studentOf(schoolId: string, email: string) {
    const user = await prisma.user.create({ data: { email, name: email.split('@')[0]! } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId } });
    await prisma.studentProfile.create({ data: { userId: user.id, schoolId } });
    return signIn(app, email);
  }

  async function enrolledStudent(target: ClassDetail, email: string) {
    const client = await studentOf(target.school.id, email);
    await client.post('/enrollments/join', { code: target.manage!.classCode }).expect(201);
    return client;
  }

  async function schedule(owner = teacher, classId = klass.id) {
    const res = await owner
      .post(`/classes/${classId}/live-sessions`, {
        title: 'Revision',
        scheduledStartAt: inMinutes(5),
        durationMinutes: 45,
      })
      .expect(201);
    return (res.body as LiveSessionResponse).session;
  }

  async function startLive(owner = teacher) {
    const session = await schedule(owner);
    await owner.post(`/live-sessions/${session.id}/start`).expect(200);
    return session;
  }

  const roomOf = async (id: string) =>
    (await prisma.liveSession.findUniqueOrThrow({ where: { id } })).roomName;

  const history = async (user: Client, id: string) =>
    (await user.get(`/live-sessions/${id}/messages`).expect(200)).body as ClassroomMessagesResponse;

  const say = async (user: Client, id: string, body: string) =>
    (
      (await user.post(`/live-sessions/${id}/messages`, { body }).expect(201))
        .body as ClassroomMessageResponse
    ).message;

  // ── CHAT-01, CHAT-02 ─────────────────────────────────────────────────

  describe('CHAT-01, CHAT-02: messages are saved, sent into the room and kept', () => {
    it('saves both people’s messages, sends each into the room, and lists them in order', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const fromTeacher = await say(teacher, session.id, 'Welcome, everyone');
      const fromStudent = await say(student, session.id, '  Good morning!\n  ');

      expect(fromTeacher).toMatchObject({
        senderName: 'Ms Rao',
        senderRole: 'HOST',
        body: 'Welcome, everyone',
        removed: false,
      });
      expect(fromStudent).toMatchObject({
        senderName: 'asha',
        senderRole: 'STUDENT',
        body: 'Good morning!',
      });
      // D1: sent into the LiveKit room by the API, on the chat topic.
      expect(media.sent).toEqual([
        {
          roomName,
          topic: CLASSROOM_CHAT_TOPIC,
          payload: { type: 'message', message: fromTeacher },
        },
        {
          roomName,
          topic: CLASSROOM_CHAT_TOPIC,
          payload: { type: 'message', message: fromStudent },
        },
      ]);

      // CHAT-02: the history is read from the database, oldest first, by both.
      for (const reader of [teacher, student]) {
        const read = await history(reader, session.id);
        expect(read.messages.map((m) => m.id)).toEqual([fromTeacher.id, fromStudent.id]);
        expect(read.canSend).toBe(true);
        expect(read.studentChatEnabled).toBe(true);
      }
      expect((await history(teacher, session.id)).canModerate).toBe(true);
      expect((await history(student, session.id)).canModerate).toBe(false);
      const stored = await prisma.classroomMessage.findMany({ orderBy: { createdAt: 'asc' } });
      expect(stored.map((m) => m.schoolId)).toEqual([schoolA.id, schoolA.id]);
    });

    it('keeps HTML as plain text and refuses empty or too-long messages', async () => {
      const session = await startLive();
      const html = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
      expect((await say(student, session.id, html)).body).toBe(html);
      await student.post(`/live-sessions/${session.id}/messages`, { body: '   ' }).expect(400);
      await student
        .post(`/live-sessions/${session.id}/messages`, { body: 'x'.repeat(1001) })
        .expect(400);
      await student.post(`/live-sessions/${session.id}/messages`, {}).expect(400);
      expect(await prisma.classroomMessage.count()).toBe(1);
    });

    it('opens the chat only while the class is live; the history stays readable afterwards', async () => {
      const session = await schedule();
      expect(await history(student, session.id)).toMatchObject({ messages: [], canSend: false });
      await student.post(`/live-sessions/${session.id}/messages`, { body: 'Early?' }).expect(409);
      await teacher.post(`/live-sessions/${session.id}/messages`, { body: 'Early' }).expect(409);

      await teacher.post(`/live-sessions/${session.id}/start`).expect(200);
      await say(student, session.id, 'Hello');
      await teacher.post(`/live-sessions/${session.id}/end`).expect(200);
      media.reset();

      const after = await history(student, session.id);
      expect(after.messages.map((m) => m.body)).toEqual(['Hello']);
      expect(after.canSend).toBe(false);
      await student.post(`/live-sessions/${session.id}/messages`, { body: 'Bye' }).expect(409);
      expect(media.sent).toEqual([]);
    });

    it('still saves the message when LiveKit cannot be reached', async () => {
      const session = await startLive();
      media.failNext = true;
      const message = await say(student, session.id, 'Is this saved?');
      expect(media.sent).toEqual([]);
      expect((await history(teacher, session.id)).messages.map((m) => m.id)).toEqual([message.id]);
    });

    it(`D3: allows at most ${CHAT_RATE_LIMIT.limit} messages a minute per person`, async () => {
      const session = await startLive();
      for (let i = 0; i < CHAT_RATE_LIMIT.limit; i += 1) {
        await say(student, session.id, `Message ${i}`);
      }
      await student.post(`/live-sessions/${session.id}/messages`, { body: 'One more' }).expect(429);
      // Counted per account: the teacher can still write.
      await say(teacher, session.id, 'Slow down, please');
    });
  });

  // ── D2: who can read and write ──────────────────────────────────────

  describe('D2: only the class’s people read the chat; administrators read only', () => {
    it('hides the chat from people outside the class and from other schools', async () => {
      const session = await startLive();
      await say(teacher, session.id, 'Private to the class');
      const foreignTeacher = await member(schoolB.id, 'b.teacher@school.test', 'TEACHER');
      const foreignAdmin = await member(schoolB.id, 'b.admin@school.test', 'ADMIN');
      for (const stranger of [outsider, foreignTeacher, foreignAdmin]) {
        await stranger.get(`/live-sessions/${session.id}/messages`).expect(404);
        await stranger.post(`/live-sessions/${session.id}/messages`, { body: 'Hi' }).expect(404);
      }
      expect(await prisma.classroomMessage.count()).toBe(1);
    });

    it('lets a school administrator read the chat but not write, remove or switch it off', async () => {
      const session = await startLive();
      const message = await say(student, session.id, 'Hello');
      const schoolAdmin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      const read = await history(schoolAdmin, session.id);
      expect(read).toMatchObject({ canSend: false, canModerate: false });
      expect(read.messages.map((m) => m.body)).toEqual(['Hello']);
      await schoolAdmin.post(`/live-sessions/${session.id}/messages`, { body: 'Hi' }).expect(403);
      await schoolAdmin.delete(`/live-sessions/${session.id}/messages/${message.id}`).expect(403);
      await schoolAdmin
        .patch(`/live-sessions/${session.id}/chat`, { studentChatEnabled: false })
        .expect(403);
    });

    it('INT-10: a student removed from the class can no longer read or write', async () => {
      const session = await startLive();
      await say(student, session.id, 'Before');
      const { enrollments } = (await teacher.get(`/classes/${klass.id}/enrollments`).expect(200))
        .body as ClassEnrollmentsResponse;
      await teacher
        .post(`/classes/${klass.id}/enrollments/${enrollments[0]!.id}/remove`)
        .expect(204);
      await drainBackgroundWork();
      await student.get(`/live-sessions/${session.id}/messages`).expect(404);
      await student.post(`/live-sessions/${session.id}/messages`, { body: 'After' }).expect(404);
    });
  });

  // ── D4: moderation ───────────────────────────────────────────────────

  describe('D4: the teacher removes messages and switches student chat off', () => {
    it('removes a message for everyone, records it, and keeps its place', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const bad = await say(student, session.id, 'Something unkind');
      const kept = await say(student, session.id, 'Sorry');
      await student.delete(`/live-sessions/${session.id}/messages/${bad.id}`).expect(403);
      media.reset();

      await teacher.delete(`/live-sessions/${session.id}/messages/${bad.id}`).expect(204);
      expect(media.sent).toEqual([
        { roomName, topic: CLASSROOM_CHAT_TOPIC, payload: { type: 'removed', messageId: bad.id } },
      ]);
      const read = await history(student, session.id);
      expect(read.messages).toEqual([
        expect.objectContaining({ id: bad.id, removed: true, body: null, senderName: 'asha' }),
        expect.objectContaining({ id: kept.id, removed: false, body: 'Sorry' }),
      ]);
      const audit = await prisma.auditLog.findMany({ where: { action: 'live.chat.remove' } });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ entityId: bad.id, schoolId: schoolA.id });

      // Again: nothing changes, nothing more is recorded or sent.
      await teacher.delete(`/live-sessions/${session.id}/messages/${bad.id}`).expect(204);
      expect(await prisma.auditLog.count({ where: { action: 'live.chat.remove' } })).toBe(1);
      expect(media.sent).toHaveLength(1);
    });

    it('finds only messages of this session', async () => {
      const session = await startLive();
      await teacher.delete(`/live-sessions/${session.id}/messages/nope`).expect(404);
      await teacher.post(`/live-sessions/${session.id}/end`).expect(200);
      const other = await startLive();
      const elsewhere = await say(student, other.id, 'Other class time');
      await teacher.delete(`/live-sessions/${session.id}/messages/${elsewhere.id}`).expect(404);
    });

    it('switches student chat off and on; the teacher can still write', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await student
        .patch(`/live-sessions/${session.id}/chat`, { studentChatEnabled: false })
        .expect(403);
      await teacher
        .patch(`/live-sessions/${session.id}/chat`, { studentChatEnabled: 'off' })
        .expect(400);

      const off = await teacher
        .patch(`/live-sessions/${session.id}/chat`, { studentChatEnabled: false })
        .expect(200);
      expect(off.body).toEqual({ studentChatEnabled: false });
      expect(media.sent).toEqual([
        {
          roomName,
          topic: CLASSROOM_CHAT_TOPIC,
          payload: { type: 'settings', studentChatEnabled: false },
        },
      ]);
      expect(await history(student, session.id)).toMatchObject({
        studentChatEnabled: false,
        canSend: false,
      });
      const refused = await student
        .post(`/live-sessions/${session.id}/messages`, { body: 'Can I?' })
        .expect(403);
      expect((refused.body as { message: string }).message).toBe(
        'The teacher has turned off chat for students.',
      );
      await say(teacher, session.id, 'Listen for a moment');

      await teacher
        .patch(`/live-sessions/${session.id}/chat`, { studentChatEnabled: true })
        .expect(200);
      await say(student, session.id, 'Thank you');
      const audit = await prisma.auditLog.findMany({
        where: { action: 'live.chat.settings' },
        orderBy: { createdAt: 'asc' },
      });
      expect(audit.map((a) => a.after)).toEqual([
        { studentChatEnabled: false },
        { studentChatEnabled: true },
      ]);
    });

    it('can no longer change the chat setting once the class is over', async () => {
      const session = await startLive();
      await teacher.post(`/live-sessions/${session.id}/end`).expect(200);
      await teacher
        .patch(`/live-sessions/${session.id}/chat`, { studentChatEnabled: false })
        .expect(409);
    });
  });
});
