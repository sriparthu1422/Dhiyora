import type {
  ClassDetail,
  ClassEnrollmentsResponse,
  ClassResponse,
  JoinLiveSessionResponse,
  LiveSessionResponse,
  LiveSessionsResponse,
  MyInvitationsResponse,
  NotificationsResponse,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { TokenVerifier } from 'livekit-server-sdk';
import request from 'supertest';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp, drainBackgroundWork, FakeGoogleVerifier } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';
import { FakeLiveMedia, signWebhook, TEST_LIVEKIT } from '../live-media.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

describe('Live classes — Sprint 13 (integration, real PostgreSQL, stand-in LiveKit)', () => {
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
    teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
    klass = await createClass(teacher, schoolA.id);
    student = await enrolledStudent(klass, 'asha@school.test');
    // In the same school, but not in this class.
    outsider = await studentOf(schoolA.id, 'ben@school.test');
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

  async function userId(email: string) {
    return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  }

  async function schedule(body: object = {}, owner = teacher, classId = klass.id) {
    const res = await owner
      .post(`/classes/${classId}/live-sessions`, {
        title: 'Revision',
        scheduledStartAt: inMinutes(5),
        durationMinutes: 45,
        ...body,
      })
      .expect(201);
    return (res.body as LiveSessionResponse).session;
  }

  async function startLive(owner = teacher) {
    const session = await schedule({}, owner);
    await owner.post(`/live-sessions/${session.id}/start`).expect(200);
    return session;
  }

  const detail = async (user: Client, id: string) =>
    ((await user.get(`/live-sessions/${id}`).expect(200)).body as LiveSessionResponse).session;

  const list = async (user: Client, query = '') =>
    (await user.get(`/live-sessions${query}`).expect(200)).body as LiveSessionsResponse;

  const join = async (user: Client, id: string) =>
    (await user.post(`/live-sessions/${id}/join`).expect(200)).body as JoinLiveSessionResponse;

  const roomOf = async (id: string) =>
    (await prisma.liveSession.findUniqueOrThrow({ where: { id } })).roomName;

  async function notifications(user: Client) {
    await drainBackgroundWork();
    return ((await user.get('/notifications').expect(200)).body as NotificationsResponse)
      .notifications;
  }

  /** Sends a webhook the way LiveKit does: its own content type, signed, no cookies or CSRF. */
  async function webhook(
    event: object,
    status: number,
    options: { secret?: string; tamper?: boolean } = {},
  ) {
    const signed = await signWebhook(event, options.secret);
    await request(app.getHttpServer())
      .post('/api/live/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', signed.authorization)
      .send(options.tamper ? signed.body.replace('participant', 'participanT') : signed.body)
      .expect(status);
  }

  let eventNumber = 0;
  const participantEvent = (
    kind: 'participant_joined' | 'participant_left',
    roomName: string,
    identity: string,
    sid = 'PA_1',
    at = Math.floor(Date.now() / 1000),
  ) => ({
    id: `EV_${++eventNumber}`,
    event: kind,
    room: { sid: 'RM_1', name: roomName },
    participant: { sid, identity },
    createdAt: String(at),
  });

  // ── LIVE-01, INT-01: scheduling ──────────────────────────────────────

  describe('LIVE-01, INT-01: the teacher schedules a live class of their class', () => {
    it('is saved against the class, its school and its teacher', async () => {
      const session = await schedule({ description: 'Chapters 1 to 3' });
      expect(session).toMatchObject({
        classId: klass.id,
        className: 'Science 8A',
        title: 'Revision',
        description: 'Chapters 1 to 3',
        status: 'SCHEDULED',
        phase: 'ready',
        viewerRole: 'host',
        actions: { edit: true, cancel: true, start: true, end: false, join: false },
        participants: [],
      });
      const row = await prisma.liveSession.findUniqueOrThrow({
        where: { id: session.id },
        include: { host: true },
      });
      expect(row.schoolId).toBe(schoolA.id);
      expect(row.host.userId).toBe(await userId('teacher@school.test'));
      expect(row.roomName).toMatch(/^dhiyora-[0-9a-f-]{36}$/);
      expect(row.scheduledEndAt.getTime() - row.scheduledStartAt.getTime()).toBe(45 * 60_000);
      expect(
        await prisma.liveSessionEvent.count({
          where: { liveSessionId: session.id, type: 'SCHEDULED' },
        }),
      ).toBe(1);
      expect(
        await prisma.auditLog.count({ where: { action: 'live.schedule', entityId: session.id } }),
      ).toBe(1);
    });

    it('S13-D3: refuses a start in the past and a class longer than 4 hours', async () => {
      const url = `/classes/${klass.id}/live-sessions`;
      const body = { title: 'Revision', scheduledStartAt: inMinutes(5), durationMinutes: 45 };
      const past = await teacher
        .post(url, { ...body, scheduledStartAt: inMinutes(-10) })
        .expect(400);
      expect((past.body as { message: string }).message).toBe('Choose a start time in the future.');
      await teacher.post(url, { ...body, durationMinutes: 241 }).expect(400);
      await teacher.post(url, { ...body, title: '' }).expect(400);
    });

    it('S13-D4: only the class’s own teacher schedules', async () => {
      const url = `/classes/${klass.id}/live-sessions`;
      const body = { title: 'Revision', scheduledStartAt: inMinutes(5), durationMinutes: 45 };
      const schoolAdmin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      const otherTeacher = await member(schoolA.id, 'other@school.test', 'TEACHER');
      const foreignTeacher = await member(schoolB.id, 'b.teacher@school.test', 'TEACHER');
      for (const user of [student, outsider, schoolAdmin, otherTeacher, foreignTeacher]) {
        await user.post(url, body).expect(404);
      }
      expect(await prisma.liveSession.count()).toBe(0);
    });

    it('S13-D5: the class’s students hear about it, and nobody else', async () => {
      const session = await schedule();
      expect(await notifications(student)).toEqual([
        expect.objectContaining({
          type: 'CLASS_SCHEDULE_CHANGED',
          title: 'Class schedule changed: Revision',
          message: 'Science 8A · New live class.',
          link: '/student/live-classes',
          dueAt: session.scheduledStartAt,
        }),
      ]);
      expect(await notifications(outsider)).toEqual([]);
      expect(await notifications(teacher)).toEqual([]);
    });
  });

  describe('editing and cancelling (only before it starts)', () => {
    it('moves a scheduled class and tells the students again', async () => {
      const session = await schedule();
      const moved = (
        await teacher
          .patch(`/live-sessions/${session.id}`, {
            scheduledStartAt: inMinutes(60),
            durationMinutes: 30,
          })
          .expect(200)
      ).body as LiveSessionResponse;
      expect(moved.session.phase).toBe('upcoming');
      const renamed = (
        await teacher.patch(`/live-sessions/${session.id}`, { title: 'Revision II' }).expect(200)
      ).body as LiveSessionResponse;
      expect(renamed.session.title).toBe('Revision II');
      const messages = (await notifications(student)).map((n) => n.message);
      // A new title alone is not a schedule change.
      expect(messages.sort()).toEqual([
        'Science 8A · New live class.',
        'Science 8A · The live class has moved.',
      ]);
    });

    it('cancels a scheduled class; it can no longer be started or changed', async () => {
      const session = await schedule();
      const cancelled = (await teacher.post(`/live-sessions/${session.id}/cancel`).expect(200))
        .body as LiveSessionResponse;
      expect(cancelled.session).toMatchObject({ status: 'CANCELLED', phase: 'cancelled' });
      await teacher.post(`/live-sessions/${session.id}/start`).expect(409);
      await teacher.patch(`/live-sessions/${session.id}`, { title: 'Again' }).expect(409);
      expect((await notifications(student)).map((n) => n.message)).toContain(
        'Science 8A · The live class was cancelled.',
      );
    });

    it('refuses to change a live class', async () => {
      const session = await startLive();
      await teacher.patch(`/live-sessions/${session.id}`, { title: 'Again' }).expect(409);
      await teacher.post(`/live-sessions/${session.id}/cancel`).expect(409);
    });
  });

  // ── INT-02, INT-12: who sees what ────────────────────────────────────

  describe('INT-02, INT-12: only the class’s people see its live classes', () => {
    it('lists upcoming classes for the teacher and enrolled students only', async () => {
      const session = await schedule();
      expect((await list(teacher)).upcoming.map((s) => s.id)).toEqual([session.id]);
      const mine = await list(student);
      expect(mine.enabled).toBe(true);
      expect(mine.upcoming).toEqual([
        expect.objectContaining({ id: session.id, viewerRole: 'student', hostName: 'teacher' }),
      ]);
      expect(mine.upcoming[0]!.actions).toEqual({
        edit: false,
        cancel: false,
        start: false,
        end: false,
        join: false,
      });
      expect((await list(outsider)).upcoming).toEqual([]);
      expect((await detail(student, session.id)).participants).toBeNull();
      await outsider.get(`/live-sessions/${session.id}`).expect(404);
    });

    it('keeps other schools out, administrators included', async () => {
      const session = await schedule();
      const foreignAdmin = await member(schoolB.id, 'b.admin@school.test', 'ADMIN');
      const foreignTeacher = await member(schoolB.id, 'b.teacher@school.test', 'TEACHER');
      for (const user of [foreignAdmin, foreignTeacher]) {
        await user.get(`/live-sessions/${session.id}`).expect(404);
        await user.get(`/live-sessions?classId=${klass.id}`).expect(404);
        await user.post(`/live-sessions/${session.id}/join`).expect(404);
        await user.post(`/live-sessions/${session.id}/start`).expect(404);
        expect((await list(user)).upcoming).toEqual([]);
      }
    });

    it('S13-D4: the school’s administrator views the class’s sessions, read-only', async () => {
      const session = await schedule();
      const schoolAdmin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      const view = await list(schoolAdmin, `?classId=${klass.id}`);
      expect(view.upcoming).toEqual([
        expect.objectContaining({ id: session.id, viewerRole: 'administer' }),
      ]);
      expect(Object.values(view.upcoming[0]!.actions)).not.toContain(true);
      await schoolAdmin.post(`/live-sessions/${session.id}/start`).expect(404);
      await schoolAdmin.post(`/live-sessions/${session.id}/cancel`).expect(404);
    });

    it('moves finished, cancelled and missed classes to "past"', async () => {
      const done = await startLive();
      await teacher.post(`/live-sessions/${done.id}/end`).expect(200);
      const cancelled = await schedule();
      await teacher.post(`/live-sessions/${cancelled.id}/cancel`).expect(200);
      const missed = await schedule();
      await prisma.liveSession.update({
        where: { id: missed.id },
        data: {
          scheduledStartAt: new Date(Date.now() - 2 * 3_600_000),
          scheduledEndAt: new Date(Date.now() - 3_600_000),
        },
      });
      const view = await list(student);
      expect(view.live).toEqual([]);
      expect(view.upcoming).toEqual([]);
      expect(view.past.map((s) => [s.id, s.phase]).sort()).toEqual(
        [
          [done.id, 'ended'],
          [cancelled.id, 'cancelled'],
          [missed.id, 'missed'],
        ].sort(),
      );
      await teacher.post(`/live-sessions/${missed.id}/start`).expect(409);
    });
  });

  // ── LIVE-02, INT-05: starting ────────────────────────────────────────

  describe('LIVE-02, INT-05: starting opens the LiveKit room', () => {
    it('opens the room, marks the class live and tells the students', async () => {
      const session = await schedule();
      expect(media.openRooms.size).toBe(0);
      const started = (await teacher.post(`/live-sessions/${session.id}/start`).expect(200))
        .body as LiveSessionResponse;
      expect(started.session).toMatchObject({
        status: 'LIVE',
        phase: 'live',
        actions: { end: true, join: true, start: false, edit: false },
      });
      expect(started.session.startedAt).not.toBeNull();
      expect([...media.openRooms]).toEqual([await roomOf(session.id)]);
      expect((await list(student)).live.map((s) => s.id)).toEqual([session.id]);
      expect((await notifications(student))[0]).toMatchObject({
        type: 'LIVE_CLASS_STARTING',
        title: 'Live class starting: Revision',
        link: `/student/live-classes/${session.id}`,
      });
      // Starting again changes nothing.
      await teacher.post(`/live-sessions/${session.id}/start`).expect(200);
    });

    it('S13-D3: opens 15 minutes before the start time', async () => {
      const later = await schedule({ scheduledStartAt: inMinutes(20) });
      const res = await teacher.post(`/live-sessions/${later.id}/start`).expect(409);
      expect((res.body as { message: string }).message).toMatch(/15 minutes before/);
      expect(media.openRooms.size).toBe(0);
    });

    it('runs one live class at a time per class', async () => {
      await startLive();
      const second = await schedule({ title: 'Second' });
      await teacher.post(`/live-sessions/${second.id}/start`).expect(409);
    });

    it('leaves the class scheduled if LiveKit cannot be reached', async () => {
      const session = await schedule();
      media.failNext = true;
      await teacher.post(`/live-sessions/${session.id}/start`).expect(503);
      expect((await detail(teacher, session.id)).status).toBe('SCHEDULED');
    });
  });

  // ── LIVE-03, LIVE-04, INT-03, INT-04: joining ────────────────────────

  describe('LIVE-03, INT-03: an enrolled student joins with a pass for that room only', () => {
    it('issues a short-lived pass in the student’s own name with student permissions', async () => {
      const session = await startLive();
      const pass = await join(student, session.id);
      const ashaId = await userId('asha@school.test');
      expect(pass).toMatchObject({
        url: TEST_LIVEKIT.publicUrl,
        role: 'STUDENT',
        identity: ashaId,
      });

      const claims = await new TokenVerifier(TEST_LIVEKIT.key, TEST_LIVEKIT.secret).verify(
        pass.token,
      );
      expect(claims.sub).toBe(ashaId);
      expect(claims.name).toBe('asha');
      expect(claims.video).toMatchObject({
        room: await roomOf(session.id),
        roomJoin: true,
        roomCreate: false,
        roomAdmin: false,
        canPublishData: false,
        canUpdateOwnMetadata: false,
      });
      expect(claims.video?.canPublishSources).toEqual(['camera', 'microphone']);
      const lifetime =
        (claims as { exp: number; nbf: number }).exp - (claims as { nbf: number }).nbf;
      expect(lifetime).toBeLessThanOrEqual(600);
      // The pass is useless with another secret (it cannot be forged).
      await expect(
        new TokenVerifier(TEST_LIVEKIT.key, 'x'.repeat(40)).verify(pass.token),
      ).rejects.toThrow();
    });

    it('gives the teacher host permissions', async () => {
      const session = await startLive();
      const pass = await join(teacher, session.id);
      expect(pass.role).toBe('HOST');
      const claims = await new TokenVerifier(TEST_LIVEKIT.key, TEST_LIVEKIT.secret).verify(
        pass.token,
      );
      expect(claims.video).toMatchObject({ canPublishData: true, roomAdmin: false });
      expect(claims.video?.canPublishSources).toEqual([
        'camera',
        'microphone',
        'screen_share',
        'screen_share_audio',
      ]);
    });
  });

  describe('LIVE-04, INT-04: everyone else is refused', () => {
    it('refuses students before the class starts and after it ends', async () => {
      const session = await schedule();
      await student.post(`/live-sessions/${session.id}/join`).expect(409);
      await teacher.post(`/live-sessions/${session.id}/join`).expect(409);
      await teacher.post(`/live-sessions/${session.id}/start`).expect(200);
      await teacher.post(`/live-sessions/${session.id}/end`).expect(200);
      await student.post(`/live-sessions/${session.id}/join`).expect(409);
    });

    it('refuses students not in the class, pending students and administrators', async () => {
      const session = await startLive();
      const pendingClass = (
        await teacher.patch(`/classes/${klass.id}`, { joinRequiresApproval: true }).expect(200)
      ).body as ClassResponse;
      const pending = await studentOf(schoolA.id, 'cara@school.test');
      await pending
        .post('/enrollments/join', { code: pendingClass.class.manage!.classCode })
        .expect(201);
      const schoolAdmin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      for (const user of [outsider, pending, schoolAdmin, platform]) {
        await user.post(`/live-sessions/${session.id}/join`).expect(404);
      }
      await request(app.getHttpServer()).post(`/api/live-sessions/${session.id}/join`).expect(403);
    });
  });

  // ── END-01, END-02 ───────────────────────────────────────────────────

  describe('END-01, END-02: ending the class', () => {
    it('saves the end, closes the room and the open connections', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const ashaId = await userId('asha@school.test');
      await webhook(participantEvent('participant_joined', roomName, ashaId), 204);
      const ended = (await teacher.post(`/live-sessions/${session.id}/end`).expect(200))
        .body as LiveSessionResponse;
      expect(ended.session).toMatchObject({
        status: 'ENDED',
        endReason: 'HOST_ENDED',
        phase: 'ended',
      });
      expect(media.closedRooms).toEqual([roomName]);
      const asha = ended.session.participants!.find((p) => p.userId === ashaId)!;
      expect(asha.connected).toBe(false);
      expect(asha.lastLeftAt).not.toBeNull();
      expect(
        await prisma.liveSessionEvent.findMany({
          where: { liveSessionId: session.id },
          select: { type: true },
          orderBy: { createdAt: 'asc' },
        }),
      ).toEqual([
        { type: 'SCHEDULED' },
        { type: 'STARTED' },
        { type: 'PARTICIPANT_JOINED' },
        { type: 'ENDED' },
      ]);
      // Only the class's teacher ends it.
      const other = await startLive();
      await student.post(`/live-sessions/${other.id}/end`).expect(404);
    });
  });

  // ── S13-5: LiveKit's webhook ─────────────────────────────────────────

  describe('S13-5: the webhook accepts only LiveKit’s signed messages', () => {
    it('refuses unsigned, wrongly signed and altered messages', async () => {
      const session = await startLive();
      const event = participantEvent(
        'participant_joined',
        await roomOf(session.id),
        await userId('asha@school.test'),
      );
      await request(app.getHttpServer())
        .post('/api/live/webhook')
        .set('Content-Type', 'application/webhook+json')
        .send(JSON.stringify(event))
        .expect(401);
      await webhook(event, 401, { secret: 'not_our_secret_0123456789_0123456789' });
      await webhook(event, 401, { tamper: true });
      const signed = await signWebhook(event);
      await request(app.getHttpServer())
        .post('/api/live/webhook')
        .set('Authorization', signed.authorization)
        .send(JSON.parse(signed.body) as object) // as JSON instead of the raw signed text
        .expect(401);
      expect(await prisma.liveSessionParticipant.count()).toBe(0);
    });

    it('records joins and leaves, once each, and adds up time in the room', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const ashaId = await userId('asha@school.test');
      const t0 = Math.floor(Date.now() / 1000) - 600;
      const joined = participantEvent('participant_joined', roomName, ashaId, 'PA_1', t0);
      await webhook(joined, 204);
      await webhook(joined, 204); // LiveKit sent it again
      // A second tab replaces the first connection after 2 minutes; the first one's "left" is late.
      await webhook(
        participantEvent('participant_joined', roomName, ashaId, 'PA_2', t0 + 120),
        204,
      );
      await webhook(participantEvent('participant_left', roomName, ashaId, 'PA_1', t0 + 130), 204);
      await webhook(participantEvent('participant_left', roomName, ashaId, 'PA_2', t0 + 300), 204);
      const [asha] = (await detail(teacher, session.id)).participants!;
      expect(asha).toMatchObject({
        userId: ashaId,
        name: 'asha',
        role: 'STUDENT',
        connected: false,
        joinCount: 2,
        totalSeconds: 300,
      });
      expect(await prisma.liveSessionEvent.count({ where: { type: 'PARTICIPANT_JOINED' } })).toBe(
        2,
      );
    });

    it('marks the teacher as host and ignores rooms and people it does not know', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await webhook(
        participantEvent('participant_joined', roomName, await userId('teacher@school.test')),
        204,
      );
      await webhook(participantEvent('participant_joined', 'someone-elses-room', 'x'), 204);
      await webhook(participantEvent('participant_joined', roomName, 'not-a-user'), 204);
      expect((await detail(teacher, session.id)).participants).toEqual([
        expect.objectContaining({ role: 'HOST', connected: true }),
      ]);
    });

    it('S13-D3: ends the class when LiveKit closes the empty room', async () => {
      const session = await startLive();
      await webhook(
        {
          id: `EV_${++eventNumber}`,
          event: 'room_finished',
          room: { sid: 'RM_1', name: await roomOf(session.id) },
          createdAt: String(Math.floor(Date.now() / 1000)),
        },
        204,
      );
      expect(await detail(teacher, session.id)).toMatchObject({
        status: 'ENDED',
        endReason: 'ROOM_EMPTY',
      });
    });
  });

  // ── INT-10, INT-11: losing access ────────────────────────────────────

  describe('INT-10, INT-11: losing access disconnects at once and blocks new passes', () => {
    it('INT-10: a student removed from the class is taken out of the live room', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const ashaId = await userId('asha@school.test');
      await join(student, session.id);
      await webhook(participantEvent('participant_joined', roomName, ashaId), 204);
      const { enrollments } = (await teacher.get(`/classes/${klass.id}/enrollments`).expect(200))
        .body as ClassEnrollmentsResponse;
      await teacher
        .post(`/classes/${klass.id}/enrollments/${enrollments[0]!.id}/remove`)
        .expect(204);
      await drainBackgroundWork();
      expect(media.removed).toEqual([{ roomName, identity: ashaId }]);
      const [asha] = (await detail(teacher, session.id)).participants!;
      expect(asha!.removedAt).not.toBeNull();
      await student.post(`/live-sessions/${session.id}/join`).expect(404);
      expect(
        await prisma.liveSessionEvent.count({
          where: { liveSessionId: session.id, type: 'PARTICIPANT_REMOVED' },
        }),
      ).toBe(1);
    });

    it('INT-11: a suspended account is disconnected and cannot get a new pass', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const ashaId = await userId('asha@school.test');
      await platform.post(`/users/${ashaId}/suspend`, { reason: 'Investigation' }).expect(200);
      await drainBackgroundWork();
      expect(media.removed).toEqual([{ roomName, identity: ashaId }]);
      await student.post(`/live-sessions/${session.id}/join`).expect(401);

      const teacherId = await userId('teacher@school.test');
      await platform.post(`/users/${teacherId}/suspend`, { reason: 'Investigation' }).expect(200);
      await drainBackgroundWork();
      expect(media.removed).toContainEqual({ roomName, identity: teacherId });
      await teacher.post(`/live-sessions/${session.id}/join`).expect(401);
    });

    it('INT-10: an earlier pass used after removal is refused when LiveKit reports the join', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const ashaId = await userId('asha@school.test');
      await join(student, session.id); // pass issued while still enrolled
      const { enrollments } = (await teacher.get(`/classes/${klass.id}/enrollments`).expect(200))
        .body as ClassEnrollmentsResponse;
      await teacher
        .post(`/classes/${klass.id}/enrollments/${enrollments[0]!.id}/remove`)
        .expect(204);
      await drainBackgroundWork();
      media.reset();

      // Asha connects with the pass she already had.
      await webhook(participantEvent('participant_joined', roomName, ashaId), 204);
      expect(media.removed).toEqual([{ roomName, identity: ashaId }]);
      expect((await detail(teacher, session.id)).participants).toEqual([]);
      const refused = await prisma.liveSessionEvent.findMany({
        where: { liveSessionId: session.id, type: 'PARTICIPANT_REMOVED' },
      });
      expect(refused.map((e) => e.data)).toEqual([{ reason: 'NO_ACCESS' }]);

      // The teacher's own joins are still counted.
      const teacherId = await userId('teacher@school.test');
      await webhook(participantEvent('participant_joined', roomName, teacherId, 'PA_t1'), 204);
      expect(media.removed).toHaveLength(1);
      expect((await detail(teacher, session.id)).participants).toHaveLength(1);
    });
  });

  // ── Not set up ───────────────────────────────────────────────────────

  describe('without LiveKit settings', () => {
    it('says live classes are not set up and changes nothing', async () => {
      class Off extends FakeLiveMedia {
        override readonly enabled = false;
      }
      const off = await createTestApp(new FakeGoogleVerifier(), new Off());
      try {
        const user = await signIn(off.app, 'teacher@school.test');
        expect((await user.get('/live-sessions').expect(200)).body).toMatchObject({
          enabled: false,
        });
        const res = await user
          .post(`/classes/${klass.id}/live-sessions`, {
            title: 'Revision',
            scheduledStartAt: inMinutes(5),
            durationMinutes: 45,
          })
          .expect(503);
        expect((res.body as { message: string }).message).toBe(
          'Live classes are not set up on this server yet.',
        );
      } finally {
        await off.app.close();
      }
      expect(await prisma.liveSession.count()).toBe(0);
    });
  });
});
