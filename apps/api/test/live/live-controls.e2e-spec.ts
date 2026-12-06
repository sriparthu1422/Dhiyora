import {
  CLASSROOM_CONTROLS_TOPIC,
  type ClassDetail,
  type ClassEnrollmentsResponse,
  type ClassResponse,
  type ClassroomMessagesResponse,
  type JoinLiveSessionResponse,
  type LiveControlsResponse,
  type LiveMyControlsResponse,
  type LiveSessionResponse,
  type LiveStudentControlsResponse,
  type MyInvitationsResponse,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { TokenVerifier } from 'livekit-server-sdk';
import request from 'supertest';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { HAND_RATE_LIMIT } from '../../src/live/live-controls.service.js';
import { createTestApp, drainBackgroundWork } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';
import { type FakeLiveMedia, signWebhook, TEST_LIVEKIT } from '../live-media.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const REMOVED =
  'The teacher removed you from this class. You can join again if the teacher lets you back in.';
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

describe('Classroom controls — Sprint 16 (integration, real PostgreSQL, stand-in LiveKit)', () => {
  let app: NestExpressApplication;
  let media: FakeLiveMedia;
  let prisma: PrismaClient;
  let schoolA: { id: string };
  let schoolB: { id: string };
  let platform: Client;
  let teacher: Client;
  let asha: Client;
  let chen: Client;
  let outsider: Client;
  let klass: ClassDetail;
  let teacherId: string;
  let ashaId: string;
  let chenId: string;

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
    asha = await enrolledStudent(klass, 'asha@school.test');
    chen = await enrolledStudent(klass, 'chen@school.test');
    outsider = await studentOf(schoolA.id, 'ben@school.test');
    teacherId = await userId('teacher@school.test');
    ashaId = await userId('asha@school.test');
    chenId = await userId('chen@school.test');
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

  const userId = async (email: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { email } })).id;

  async function schedule() {
    const res = await teacher
      .post(`/classes/${klass.id}/live-sessions`, {
        title: 'Revision',
        scheduledStartAt: inMinutes(5),
        durationMinutes: 45,
      })
      .expect(201);
    return (res.body as LiveSessionResponse).session;
  }

  async function startLive() {
    const session = await schedule();
    await teacher.post(`/live-sessions/${session.id}/start`).expect(200);
    media.reset(); // only what the controls send is checked below
    return session;
  }

  const roomOf = async (id: string) =>
    (await prisma.liveSession.findUniqueOrThrow({ where: { id } })).roomName;

  const controls = async (user: Client, id: string) =>
    (await user.get(`/live-sessions/${id}/controls`).expect(200)).body as LiveControlsResponse;

  const raise = async (user: Client, id: string, raised = true) =>
    (
      (await user.put(`/live-sessions/${id}/hand`, { raised }).expect(200))
        .body as LiveMyControlsResponse
    ).me;

  const setAccess = async (id: string, who: string, body: object) =>
    (
      (await teacher.patch(`/live-sessions/${id}/participants/${who}`, body).expect(200))
        .body as LiveStudentControlsResponse
    ).student;

  async function passSources(user: Client, id: string) {
    const pass = (await user.post(`/live-sessions/${id}/join`).expect(200))
      .body as JoinLiveSessionResponse;
    const claims = await new TokenVerifier(TEST_LIVEKIT.key, TEST_LIVEKIT.secret).verify(
      pass.token,
    );
    return { canPublish: claims.video?.canPublish, sources: claims.video?.canPublishSources };
  }

  let eventNumber = 0;
  async function webhook(
    kind: 'participant_joined' | 'participant_left',
    roomName: string,
    identity: string,
    sid = 'PA_1',
  ) {
    const signed = await signWebhook({
      id: `EV_${++eventNumber}`,
      event: kind,
      room: { sid: 'RM_1', name: roomName },
      participant: { sid, identity },
      createdAt: String(Math.floor(Date.now() / 1000)),
    });
    await request(app.getHttpServer())
      .post('/api/live/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', signed.authorization)
      .send(signed.body)
      .expect(204);
  }

  const events = (sessionId: string, type: string) =>
    prisma.liveSessionEvent.findMany({
      where: { liveSessionId: sessionId, type: type as never },
      orderBy: { createdAt: 'asc' },
    });

  // ── LIVE-08, D4: raise hand ──────────────────────────────────────────

  describe('LIVE-08, D4: students raise their hand and the teacher sees it', () => {
    it('saves the hand, tells only the teacher, and lists hands for the teacher', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const me = await raise(asha, session.id);
      expect(me.handRaisedAt).not.toBeNull();
      expect(media.sent).toEqual([
        {
          roomName,
          topic: CLASSROOM_CONTROLS_TOPIC,
          to: [teacherId],
          payload: {
            type: 'student',
            student: expect.objectContaining({
              userId: ashaId,
              name: 'asha',
              handRaisedAt: me.handRaisedAt,
            }) as unknown,
          },
        },
      ]);
      // Raising again changes nothing.
      expect((await raise(asha, session.id)).handRaisedAt).toBe(me.handRaisedAt);
      expect(media.sent).toHaveLength(1);

      const forTeacher = await controls(teacher, session.id);
      expect(forTeacher).toMatchObject({ canControl: true, me: null });
      expect(forTeacher.students).toEqual([
        expect.objectContaining({ userId: ashaId, handRaisedAt: me.handRaisedAt, blocked: false }),
      ]);
      // A student sees only their own controls (D4).
      expect(await controls(chen, session.id)).toMatchObject({
        canControl: false,
        students: null,
        me: { handRaisedAt: null, microphoneAllowed: true, screenShareAllowed: false },
      });
      expect(await events(session.id, 'HAND_RAISED')).toHaveLength(1);

      // The student lowers it.
      expect((await raise(asha, session.id, false)).handRaisedAt).toBeNull();
      expect(await events(session.id, 'HAND_LOWERED')).toHaveLength(1);
    });

    it('lets the teacher lower a hand, telling the teacher and that student', async () => {
      const session = await startLive();
      await raise(asha, session.id);
      media.reset();
      const res = await teacher
        .delete(`/live-sessions/${session.id}/participants/${ashaId}/hand`)
        .expect(200);
      expect((res.body as LiveStudentControlsResponse).student.handRaisedAt).toBeNull();
      expect(media.sent.map((s) => [s.to, (s.payload as { type: string }).type])).toEqual([
        [[teacherId], 'student'],
        [[ashaId], 'access'],
      ]);
      expect((await controls(asha, session.id)).me?.handRaisedAt).toBeNull();
      // Students can't lower someone else's hand.
      await raise(asha, session.id);
      await chen.delete(`/live-sessions/${session.id}/participants/${ashaId}/hand`).expect(403);
    });

    it('lowers the hand when the student leaves, but not when an older tab closes', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await webhook('participant_joined', roomName, ashaId, 'PA_1');
      await webhook('participant_joined', roomName, ashaId, 'PA_2'); // a second tab replaces it
      await raise(asha, session.id);
      await webhook('participant_left', roomName, ashaId, 'PA_1');
      expect((await controls(asha, session.id)).me?.handRaisedAt).not.toBeNull();
      media.reset();
      await webhook('participant_left', roomName, ashaId, 'PA_2');
      expect((await controls(asha, session.id)).me?.handRaisedAt).toBeNull();
      expect(media.sent).toEqual([
        expect.objectContaining({
          to: [teacherId],
          payload: {
            type: 'student',
            student: expect.objectContaining({
              userId: ashaId,
              handRaisedAt: null,
              connected: false,
            }) as unknown,
          },
        }),
      ]);
    });

    it('is for students of a live class only, and limited per student', async () => {
      const schedulePlanned = await schedule();
      await asha.put(`/live-sessions/${schedulePlanned.id}/hand`, { raised: true }).expect(409);
      await teacher.post(`/live-sessions/${schedulePlanned.id}/start`).expect(200);
      const id = schedulePlanned.id;
      await teacher.put(`/live-sessions/${id}/hand`, { raised: true }).expect(403);
      await asha.put(`/live-sessions/${id}/hand`, { raised: 'yes' }).expect(400);
      await outsider.put(`/live-sessions/${id}/hand`, { raised: true }).expect(404);
      const schoolAdmin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      await schoolAdmin.put(`/live-sessions/${id}/hand`, { raised: true }).expect(403);

      // Asha's two refused requests above count too.
      for (let i = 2; i < HAND_RATE_LIMIT.limit; i += 1) {
        await raise(asha, id, i % 2 === 0);
      }
      await asha.put(`/live-sessions/${id}/hand`, { raised: true }).expect(429);
      await raise(chen, id); // counted per account
    });
  });

  // ── LIVE-09, D1: mute ────────────────────────────────────────────────

  describe('LIVE-09, D1: the teacher mutes on the server', () => {
    it('mutes a student’s microphone or camera through LiveKit and tells only that student', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await teacher
        .post(`/live-sessions/${session.id}/participants/${ashaId}/mute`, { source: 'microphone' })
        .expect(204);
      await teacher
        .post(`/live-sessions/${session.id}/participants/${ashaId}/mute`, { source: 'camera' })
        .expect(204);
      expect(media.muted).toEqual([
        { roomName, identity: ashaId, source: 'microphone' },
        { roomName, identity: ashaId, source: 'camera' },
      ]);
      expect(media.sent).toEqual([
        {
          roomName,
          topic: CLASSROOM_CONTROLS_TOPIC,
          to: [ashaId],
          payload: { type: 'muted', source: 'microphone' },
        },
        {
          roomName,
          topic: CLASSROOM_CONTROLS_TOPIC,
          to: [ashaId],
          payload: { type: 'muted', source: 'camera' },
        },
      ]);
      expect(await events(session.id, 'PARTICIPANT_MUTED')).toHaveLength(2);
      // D1: a plain mute doesn't take the microphone away; the student may turn it on again.
      expect(await passSources(asha, session.id)).toEqual({
        canPublish: true,
        sources: ['camera', 'microphone'],
      });
    });

    it('refuses students, other people, bad input and an unreachable LiveKit', async () => {
      const session = await startLive();
      const url = (who: string) => `/live-sessions/${session.id}/participants/${who}/mute`;
      await chen.post(url(ashaId), { source: 'microphone' }).expect(403);
      await teacher.post(url(ashaId), { source: 'screen' }).expect(400);
      await teacher.post(url(teacherId), { source: 'microphone' }).expect(404);
      await teacher
        .post(url(await userId('ben@school.test')), { source: 'microphone' })
        .expect(404);
      await teacher.post(url('nobody'), { source: 'microphone' }).expect(404);
      media.failNext = true;
      await teacher.post(url(ashaId), { source: 'microphone' }).expect(503);
      expect(media.muted).toEqual([]);
    });

    it('mutes every student’s microphone, never the teacher’s', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await webhook('participant_joined', roomName, ashaId, 'PA_a');
      await webhook('participant_joined', roomName, chenId, 'PA_c');
      media.reset();
      media.microphonesOn = 2;
      const res = await teacher.post(`/live-sessions/${session.id}/mute-all`).expect(201);
      expect(res.body).toEqual({ muted: 2 });
      expect(media.mutedEveryone).toEqual([{ roomName, exceptIdentity: teacherId }]);
      expect(media.sent).toEqual([
        expect.objectContaining({
          payload: { type: 'muted', source: 'microphone' },
          to: expect.arrayContaining([ashaId, chenId]) as unknown,
        }),
      ]);
      await asha.post(`/live-sessions/${session.id}/mute-all`).expect(403);
    });
  });

  // ── S16-3, S16-5, D2: what each student may use ──────────────────────

  describe('S16-3: the teacher decides what each student may use', () => {
    it('locks the microphone: muted, removed from LiveKit permissions and every new pass', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const locked = await setAccess(session.id, ashaId, { microphoneAllowed: false });
      expect(locked).toMatchObject({
        userId: ashaId,
        microphoneAllowed: false,
        cameraAllowed: true,
      });
      // It goes quiet at once, then LiveKit stops allowing it.
      expect(media.muted).toEqual([{ roomName, identity: ashaId, source: 'microphone' }]);
      expect(media.access).toEqual([
        {
          roomName,
          identity: ashaId,
          access: { microphone: false, camera: true, screenShare: false },
        },
      ]);
      expect(media.sent.map((s) => [s.to, (s.payload as { type: string }).type])).toEqual([
        [[teacherId], 'student'],
        [[ashaId], 'access'],
      ]);
      // A reload or reconnect gets a pass without the microphone (server-enforced).
      expect(await passSources(asha, session.id)).toEqual({
        canPublish: true,
        sources: ['camera'],
      });
      // Others are untouched.
      expect(await passSources(chen, session.id)).toEqual({
        canPublish: true,
        sources: ['camera', 'microphone'],
      });

      const audit = await prisma.auditLog.findMany({
        where: { action: 'live.participant.access' },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        entityId: session.id,
        schoolId: schoolA.id,
        before: expect.objectContaining({ userId: ashaId, microphoneAllowed: true }) as unknown,
        after: expect.objectContaining({ userId: ashaId, microphoneAllowed: false }) as unknown,
      });
      expect(await events(session.id, 'PERMISSIONS_CHANGED')).toHaveLength(1);

      // Nothing allowed at all: the pass can't publish (never an empty list = everything).
      await setAccess(session.id, ashaId, { cameraAllowed: false });
      expect((await passSources(asha, session.id)).canPublish).toBe(false);

      // Allowed again.
      await setAccess(session.id, ashaId, { microphoneAllowed: true, cameraAllowed: true });
      expect(await passSources(asha, session.id)).toEqual({
        canPublish: true,
        sources: ['camera', 'microphone'],
      });
      // The same settings again change and record nothing.
      media.reset();
      await setAccess(session.id, ashaId, { microphoneAllowed: true });
      expect(media.access).toEqual([]);
      expect(await prisma.auditLog.count({ where: { action: 'live.participant.access' } })).toBe(3);
    });

    it('D2: lets one student at a time share a screen', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await setAccess(session.id, ashaId, { screenShareAllowed: true });
      expect((await passSources(asha, session.id)).sources).toEqual([
        'camera',
        'microphone',
        'screen_share',
        'screen_share_audio',
      ]);
      media.reset();
      await setAccess(session.id, chenId, { screenShareAllowed: true });
      // Asha loses it first, then Chen gets it.
      expect(media.access).toEqual([
        {
          roomName,
          identity: ashaId,
          access: { microphone: true, camera: true, screenShare: false },
        },
        {
          roomName,
          identity: chenId,
          access: { microphone: true, camera: true, screenShare: true },
        },
      ]);
      expect((await controls(asha, session.id)).me?.screenShareAllowed).toBe(false);
      expect((await controls(chen, session.id)).me?.screenShareAllowed).toBe(true);
      expect(await prisma.auditLog.count({ where: { action: 'live.participant.access' } })).toBe(3);
    });

    it('D5: turns chat off for one student only', async () => {
      const session = await startLive();
      await setAccess(session.id, ashaId, { chatAllowed: false });
      expect(media.access).toHaveLength(1); // LiveKit permissions are sent unchanged
      const refused = await asha
        .post(`/live-sessions/${session.id}/messages`, { body: 'Hello?' })
        .expect(403);
      expect((refused.body as { message: string }).message).toBe(
        'The teacher has turned off chat for you.',
      );
      const read = (await asha.get(`/live-sessions/${session.id}/messages`).expect(200))
        .body as ClassroomMessagesResponse;
      expect(read).toMatchObject({ canSend: false, mutedForYou: true, studentChatEnabled: true });
      await chen.post(`/live-sessions/${session.id}/messages`, { body: 'Hi' }).expect(201);

      await setAccess(session.id, ashaId, { chatAllowed: true });
      await asha.post(`/live-sessions/${session.id}/messages`, { body: 'Thanks' }).expect(201);
    });

    it('applies saved permissions again when LiveKit reports the student joined', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await setAccess(session.id, ashaId, { cameraAllowed: false });
      media.reset();
      await webhook('participant_joined', roomName, ashaId);
      expect(media.access).toEqual([
        {
          roomName,
          identity: ashaId,
          access: { microphone: true, camera: false, screenShare: false },
        },
      ]);
      // An unrestricted student needs nothing re-applied.
      media.reset();
      await webhook('participant_joined', roomName, chenId, 'PA_c');
      expect(media.access).toEqual([]);
    });

    it('is the class teacher’s alone, only while live, and changes nothing if LiveKit is down', async () => {
      const session = await schedule();
      const url = `/live-sessions/${session.id}/participants/${ashaId}`;
      await teacher.patch(url, { microphoneAllowed: false }).expect(409);
      await teacher.post(`/live-sessions/${session.id}/start`).expect(200);
      await teacher.patch(url, {}).expect(400);
      await teacher.patch(url, { blocked: true }).expect(400);
      await asha.patch(url, { microphoneAllowed: true }).expect(403);
      await chen.patch(url, { microphoneAllowed: false }).expect(403);
      const schoolAdmin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      await schoolAdmin.patch(url, { microphoneAllowed: false }).expect(403);
      // Administrators can look (read-only).
      expect((await controls(schoolAdmin, session.id)).canControl).toBe(false);
      const foreignTeacher = await member(schoolB.id, 'b.teacher@school.test', 'TEACHER');
      await foreignTeacher.patch(url, { microphoneAllowed: false }).expect(404);
      await foreignTeacher.get(`/live-sessions/${session.id}/controls`).expect(404);
      await outsider.get(`/live-sessions/${session.id}/controls`).expect(404);

      media.failNext = true;
      await teacher.patch(url, { microphoneAllowed: false }).expect(503);
      expect((await controls(asha, session.id)).me?.microphoneAllowed).toBe(true);
      expect(await prisma.auditLog.count({ where: { action: 'live.participant.access' } })).toBe(0);
    });
  });

  // ── S16-4, D3: remove and let back in ────────────────────────────────

  describe('S16-4, D3: removing a student and letting them back in', () => {
    it('disconnects the student and keeps them out of this session until let back in', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await raise(asha, session.id);
      const res = await teacher
        .post(`/live-sessions/${session.id}/participants/${ashaId}/remove`)
        .expect(201);
      expect((res.body as LiveStudentControlsResponse).student).toMatchObject({
        blocked: true,
        handRaisedAt: null,
      });
      expect(media.removed).toEqual([{ roomName, identity: ashaId }]);

      // No new pass, no chat, no hand.
      const refused = await asha.post(`/live-sessions/${session.id}/join`).expect(403);
      expect((refused.body as { message: string }).message).toBe(REMOVED);
      await asha.post(`/live-sessions/${session.id}/messages`, { body: 'Hi' }).expect(403);
      await asha.put(`/live-sessions/${session.id}/hand`, { raised: true }).expect(403);
      expect((await controls(asha, session.id)).me?.blocked).toBe(true);

      // A pass issued before the removal is refused when LiveKit reports the join.
      media.reset();
      await webhook('participant_joined', roomName, ashaId, 'PA_old');
      expect(media.removed).toEqual([{ roomName, identity: ashaId }]);
      const removedEvents = await events(session.id, 'PARTICIPANT_REMOVED');
      expect(removedEvents.map((e) => (e.data as { reason: string }).reason)).toEqual([
        'HOST_REMOVED',
        'BLOCKED',
      ]);

      // Removing again disconnects again but records nothing new.
      await teacher.post(`/live-sessions/${session.id}/participants/${ashaId}/remove`).expect(201);
      expect(await prisma.auditLog.count({ where: { action: 'live.participant.remove' } })).toBe(1);

      // Their place in the class is unchanged (D3).
      const enrollment = await prisma.enrollment.findFirstOrThrow({
        where: { classId: klass.id, student: { userId: ashaId } },
      });
      expect(enrollment.status).toBe('ACTIVE');

      // Let back in.
      const back = await teacher
        .post(`/live-sessions/${session.id}/participants/${ashaId}/readmit`)
        .expect(201);
      expect((back.body as LiveStudentControlsResponse).student.blocked).toBe(false);
      await asha.post(`/live-sessions/${session.id}/join`).expect(200);
      await asha.post(`/live-sessions/${session.id}/messages`, { body: 'Back' }).expect(201);
      expect(await events(session.id, 'PARTICIPANT_READMITTED')).toHaveLength(1);
      const audit = await prisma.auditLog.findMany({
        where: { action: { in: ['live.participant.remove', 'live.participant.readmit'] } },
        orderBy: { createdAt: 'asc' },
      });
      expect(audit.map((a) => a.action)).toEqual([
        'live.participant.remove',
        'live.participant.readmit',
      ]);
      // Letting in someone who isn't out changes nothing.
      await teacher.post(`/live-sessions/${session.id}/participants/${ashaId}/readmit`).expect(201);
      expect(await prisma.auditLog.count({ where: { action: 'live.participant.readmit' } })).toBe(
        1,
      );
    });

    it('keeps the student out even if LiveKit can’t be reached; trying again disconnects them', async () => {
      const session = await startLive();
      media.failNext = true;
      await teacher.post(`/live-sessions/${session.id}/participants/${ashaId}/remove`).expect(503);
      await asha.post(`/live-sessions/${session.id}/join`).expect(403);
      await teacher.post(`/live-sessions/${session.id}/participants/${ashaId}/remove`).expect(201);
      expect(media.removed).toHaveLength(1);
    });

    it('is refused to students, other schools and for people outside the class', async () => {
      const session = await startLive();
      const url = (who: string) => `/live-sessions/${session.id}/participants/${who}/remove`;
      await chen.post(url(ashaId)).expect(403);
      await teacher.post(url(teacherId)).expect(404);
      await teacher.post(url(await userId('ben@school.test'))).expect(404);
      const foreignAdmin = await member(schoolB.id, 'b.admin@school.test', 'ADMIN');
      await foreignAdmin.post(url(ashaId)).expect(404);
      expect(media.removed).toEqual([]);
    });

    it('INT-10: a student removed from the class loses the controls too', async () => {
      const session = await startLive();
      await raise(asha, session.id);
      const { enrollments } = (await teacher.get(`/classes/${klass.id}/enrollments`).expect(200))
        .body as ClassEnrollmentsResponse;
      const ashaEnrollment = enrollments.find((e) => e.student.name === 'asha')!;
      await teacher
        .post(`/classes/${klass.id}/enrollments/${ashaEnrollment.id}/remove`)
        .expect(204);
      await drainBackgroundWork();
      await asha.get(`/live-sessions/${session.id}/controls`).expect(404);
      await asha.put(`/live-sessions/${session.id}/hand`, { raised: false }).expect(404);
      await teacher
        .patch(`/live-sessions/${session.id}/participants/${ashaId}`, { microphoneAllowed: false })
        .expect(404);
    });
  });
});
