import {
  type ClassDetail,
  type ClassEnrollmentsResponse,
  type ClassResponse,
  type LiveSessionResponse,
  type MyInvitationsResponse,
  WHITEBOARD_TOPIC,
  WHITEBOARD_UPDATE_CONTENT_TYPE,
  type WhiteboardImageResponse,
  type WhiteboardResponse,
  type WhiteboardSnapshotResponse,
  type WhiteboardSnapshotsResponse,
  type WhiteboardState,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as Y from 'yjs';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { BOARD_ROOTS } from '../../src/live/whiteboard-check.js';
import { createTestApp, drainBackgroundWork } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';
import { sampleFiles } from '../files.js';
import type { FakeLiveMedia } from '../live-media.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const NOT_ALLOWED = 'The teacher hasn’t let you draw on the whiteboard.';
const NOT_YOURS = 'You can change only your own drawings.';
const TEACHER_ONLY = 'Only the class’s teacher can do this.';
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

/** A browser's copy of a board: it collects the changes it would send, as the web app does. */
class Board {
  readonly doc = new Y.Doc();
  private sent: Uint8Array[] = [];

  constructor(state?: WhiteboardState) {
    this.doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') this.sent.push(u);
    });
    if (state) this.receive(state.update);
  }

  receive(update: string) {
    Y.applyUpdate(this.doc, Buffer.from(update, 'base64'), 'remote');
  }

  change(fn: () => void): Uint8Array {
    this.sent = [];
    this.doc.transact(fn);
    return Y.mergeUpdates(this.sent);
  }

  page(id = 'p1') {
    return this.doc.getMap<Y.Array<Y.Map<unknown>>>(BOARD_ROOTS.content).get(id)!;
  }

  addPage(id = 'p1') {
    return this.change(() => {
      this.doc.getArray<string>(BOARD_ROOTS.pages).push([id]);
      this.doc.getMap(BOARD_ROOTS.content).set(id, new Y.Array());
      this.doc.getMap(BOARD_ROOTS.view).set('page', id);
    });
  }

  draw(id: string) {
    return this.change(() => {
      const item = new Y.Map<unknown>();
      this.page().push([item]);
      item.set('id', id);
      item.set('type', 'pen');
      item.set('color', '#000000');
      const points = new Y.Array<number>();
      item.set('points', points);
      points.push([10, 10, 50, 60]);
    });
  }

  erase(id: string) {
    return this.change(() => {
      const index = this.page()
        .toArray()
        .findIndex((m) => m.get('id') === id);
      this.page().delete(index, 1);
    });
  }

  ids(page = 'p1'): string[] {
    const list = this.doc.getMap<Y.Array<Y.Map<unknown>>>(BOARD_ROOTS.content).get(page);
    return list ? list.toArray().map((m) => m.get('id') as string) : [];
  }
}

describe('Whiteboard — Sprint 17 (integration, real PostgreSQL, stand-in LiveKit)', () => {
  let app: NestExpressApplication;
  let media: FakeLiveMedia;
  let prisma: PrismaClient;
  let schoolA: { id: string };
  let schoolB: { id: string };
  let platform: Client;
  let teacher: Client;
  let asha: Client;
  let chen: Client;
  let klass: ClassDetail;
  let ashaId: string;
  let teacherId: string;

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
    ashaId = await userId('asha@school.test');
    teacherId = await userId('teacher@school.test');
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
    media.reset();
    return session;
  }

  const board = async (user: Client, id: string, since?: Uint8Array) =>
    (
      (
        await user
          .get(
            `/live-sessions/${id}/whiteboard${since ? `?since=${encodeURIComponent(b64(since))}` : ''}`,
          )
          .expect(200)
      ).body as WhiteboardResponse
    ).board;

  const send = (user: Client, id: string, update: Uint8Array, epoch = 0) =>
    user.postBytes(
      `/live-sessions/${id}/whiteboard/updates?epoch=${epoch}`,
      update,
      WHITEBOARD_UPDATE_CONTENT_TYPE,
    );

  /** The teacher's board with a first page, already saved. */
  async function teacherBoard(id: string) {
    const b = new Board(await board(teacher, id));
    await send(teacher, id, b.addPage()).expect(204);
    return b;
  }

  const saved = async (user: Client, id: string) => new Board(await board(user, id));

  const roomOf = async (id: string) =>
    (await prisma.liveSession.findUniqueOrThrow({ where: { id } })).roomName;

  const allowAsha = (id: string, allowed = true) =>
    teacher.patch(`/live-sessions/${id}/participants/${ashaId}`, { whiteboardAllowed: allowed });

  // ── WB-01, WB-02: drawing is saved and sent to the room ──────────────

  describe('WB-01 and WB-02: drawing', () => {
    it('saves the teacher’s drawing and sends it to everyone in the room', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const b = await teacherBoard(session.id);
      media.reset();
      const stroke = b.draw('t1');
      await send(teacher, session.id, stroke).expect(204);

      expect(media.sent).toEqual([
        {
          roomName,
          topic: WHITEBOARD_TOPIC,
          payload: { type: 'update', epoch: 0, update: b64(stroke) },
        },
      ]);
      // WB-02: a student opening the board sees it.
      const read = await board(asha, session.id);
      expect(new Board(read).ids()).toEqual(['t1']);
      expect(read).toMatchObject({
        epoch: 0,
        canDraw: false,
        drawRefusal: NOT_ALLOWED,
        canManage: false,
        studentsCanDraw: false,
        live: true,
        myClientIds: [],
      });
      // The teacher's own client ID is recorded as theirs.
      expect(await board(teacher, session.id)).toMatchObject({
        canDraw: true,
        canManage: true,
        myClientIds: [b.doc.clientID],
      });
      const rows = await prisma.whiteboardUpdate.findMany({ orderBy: { seq: 'asc' } });
      expect(rows.map((r) => [r.seq, r.userId])).toEqual([
        [1, teacherId],
        [2, teacherId],
      ]);
    });

    it('does not save or send a change that holds nothing new', async () => {
      const session = await startLive();
      const b = await teacherBoard(session.id);
      const stroke = b.draw('t1');
      await send(teacher, session.id, stroke).expect(204);
      media.reset();
      await send(teacher, session.id, stroke).expect(204);
      expect(media.sent).toEqual([]);
      expect(await prisma.whiteboardUpdate.count()).toBe(2);
    });

    it('keeps the drawing when LiveKit cannot be reached', async () => {
      const session = await startLive();
      const b = await teacherBoard(session.id);
      media.failNext = true;
      await send(teacher, session.id, b.draw('t1')).expect(204);
      expect((await saved(asha, session.id)).ids()).toEqual(['t1']);
    });
  });

  // ── D3: who may draw ─────────────────────────────────────────────────

  describe('D3: students draw only when the teacher allows it', () => {
    it('refuses a student until allowed, per student or for everyone', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      await teacherBoard(session.id);
      const a = new Board(await board(asha, session.id));
      const c = new Board(await board(chen, session.id));

      let res = await send(asha, session.id, a.draw('a1')).expect(403);
      expect(res.body).toMatchObject({ message: NOT_ALLOWED });

      // Per student, through the Sprint 16 controls.
      media.reset();
      const allowed = await allowAsha(session.id).expect(200);
      expect(allowed.body).toMatchObject({ student: { whiteboardAllowed: true } });
      expect(media.sent).toContainEqual(
        expect.objectContaining({
          to: [ashaId],
          payload: expect.objectContaining({
            type: 'access',
            me: expect.objectContaining({ whiteboardAllowed: true }) as unknown,
          }) as unknown,
        }),
      );
      // LiveKit permissions are unchanged by a whiteboard setting.
      expect(media.access.every((a) => a.access.microphone && a.access.camera)).toBe(true);
      const fresh = new Board(await board(asha, session.id));
      expect((await board(asha, session.id)).canDraw).toBe(true);
      await send(asha, session.id, fresh.draw('a1')).expect(204);
      res = await send(chen, session.id, c.draw('c1')).expect(403);

      // Everyone can draw.
      await chen
        .patch(`/live-sessions/${session.id}/whiteboard`, { studentsCanDraw: true })
        .expect(403);
      media.reset();
      const on = await teacher
        .patch(`/live-sessions/${session.id}/whiteboard`, { studentsCanDraw: true })
        .expect(200);
      expect(on.body).toEqual({ studentsCanDraw: true });
      expect(media.sent).toEqual([
        { roomName, topic: WHITEBOARD_TOPIC, payload: { type: 'settings', studentsCanDraw: true } },
      ]);
      const c2 = new Board(await board(chen, session.id));
      await send(chen, session.id, c2.draw('c1')).expect(204);
      expect((await saved(teacher, session.id)).ids()).toEqual(['a1', 'c1']);

      const audit = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'live.whiteboard.settings' },
      });
      expect(audit.after).toEqual({ studentsCanDraw: true });
      expect(
        await prisma.liveSessionEvent.count({ where: { type: 'WHITEBOARD_SETTINGS_CHANGED' } }),
      ).toBe(1);
    });

    it('stops a student drawing when the teacher turns it off again', async () => {
      const session = await startLive();
      await teacherBoard(session.id);
      await allowAsha(session.id).expect(200);
      const a = new Board(await board(asha, session.id));
      await send(asha, session.id, a.draw('a1')).expect(204);
      await allowAsha(session.id, false).expect(200);
      await send(asha, session.id, a.draw('a2')).expect(403);
      expect((await saved(teacher, session.id)).ids()).toEqual(['a1']);
    });

    it('lets a school administrator look but not draw or manage', async () => {
      const session = await startLive();
      const b = await teacherBoard(session.id);
      await send(teacher, session.id, b.draw('t1')).expect(204);
      const admin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      const read = await board(admin, session.id);
      expect(read).toMatchObject({ canDraw: false, canManage: false });
      expect(new Board(read).ids()).toEqual(['t1']);
      const res = await send(admin, session.id, new Board(read).draw('x')).expect(403);
      expect(res.body).toMatchObject({
        message: 'School administrators can see the whiteboard but not draw on it.',
      });
      await admin.post(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(403);
      await admin.get(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(403);
    });

    it('allows drawing only while the class is live; the board stays readable after', async () => {
      const session = await schedule();
      const early = new Board(await board(teacher, session.id));
      await send(teacher, session.id, early.addPage()).expect(409);
      await teacher.post(`/live-sessions/${session.id}/start`).expect(200);
      const b = await teacherBoard(session.id);
      await send(teacher, session.id, b.draw('t1')).expect(204);
      await teacher.post(`/live-sessions/${session.id}/end`).expect(200);
      await drainBackgroundWork();

      const res = await send(teacher, session.id, b.draw('t2')).expect(409);
      expect(res.body).toMatchObject({
        message: 'The whiteboard can be changed only while the class is live.',
      });
      const after = await board(asha, session.id);
      expect(after).toMatchObject({ live: false, canDraw: false, canManage: false });
      expect(new Board(after).ids()).toEqual(['t1']);
    });
  });

  // ── D4: students change only their own drawings ──────────────────────

  describe('D4: the server checks every change', () => {
    async function withStudentDrawing() {
      const session = await startLive();
      const t = await teacherBoard(session.id);
      await send(teacher, session.id, t.draw('t1')).expect(204);
      await teacher
        .patch(`/live-sessions/${session.id}/whiteboard`, { studentsCanDraw: true })
        .expect(200);
      const a = new Board(await board(asha, session.id));
      await send(asha, session.id, a.draw('a1')).expect(204);
      return { session, t, a };
    }

    it('lets a student erase their own drawing but not the teacher’s or another student’s', async () => {
      const { session, a } = await withStudentDrawing();
      const c = new Board(await board(chen, session.id));

      let res = await send(asha, session.id, a.erase('t1')).expect(403);
      expect(res.body).toMatchObject({ message: NOT_YOURS });
      // The refused change is not saved; the page loads the board again and carries on.
      const again = new Board(await board(asha, session.id));
      expect(again.ids()).toEqual(['t1', 'a1']);
      res = await send(chen, session.id, c.erase('a1')).expect(403);
      expect(res.body).toMatchObject({ message: NOT_YOURS });
      await send(asha, session.id, again.erase('a1')).expect(204);
      expect((await saved(teacher, session.id)).ids()).toEqual(['t1']);
    });

    it('refuses a student who sends a change written under someone else’s client ID', async () => {
      const { session, t } = await withStudentDrawing();
      const replay = t.draw('t2'); // the teacher's bytes, sent by Asha
      const res = await send(asha, session.id, replay).expect(403);
      expect(res.body).toMatchObject({ message: NOT_YOURS });
      expect((await saved(teacher, session.id)).ids()).toEqual(['t1', 'a1']);
    });

    it('refuses a student who adds a page or changes the page everyone sees', async () => {
      const { session } = await withStudentDrawing();
      const a = new Board(await board(asha, session.id));
      let res = await send(asha, session.id, a.addPage('p2')).expect(403);
      expect(res.body).toMatchObject({ message: TEACHER_ONLY });
      const a2 = new Board(await board(asha, session.id));
      res = await send(
        asha,
        session.id,
        a2.change(() => a2.doc.getMap(BOARD_ROOTS.view).set('open', false)),
      ).expect(403);
      expect(res.body).toMatchObject({ message: TEACHER_ONLY });
    });

    it('lets the teacher erase anyone’s drawing and add pages', async () => {
      const { session } = await withStudentDrawing();
      const t = new Board(await board(teacher, session.id));
      await send(teacher, session.id, t.erase('a1')).expect(204);
      await send(teacher, session.id, t.addPage('p2')).expect(204);
      const read = await saved(asha, session.id);
      expect(read.ids()).toEqual(['t1']);
      expect(read.doc.getArray(BOARD_ROOTS.pages).toArray()).toEqual(['p1', 'p2']);
    });
  });

  // ── Errors and limits ────────────────────────────────────────────────

  describe('changes that cannot be accepted', () => {
    it('refuses changes that are not readable, empty, too large or sent the wrong way', async () => {
      const session = await startLive();
      const path = `/live-sessions/${session.id}/whiteboard/updates`;
      let res = await send(teacher, session.id, new Uint8Array([255, 255, 255, 255, 9])).expect(
        400,
      );
      expect(res.body).toMatchObject({ message: 'This whiteboard change could not be read.' });
      await send(teacher, session.id, new Uint8Array()).expect(400);
      res = await send(teacher, session.id, new Uint8Array(256 * 1024 + 1)).expect(413);
      expect(res.body).toMatchObject({
        message: 'This change is too large for the whiteboard. Try a smaller change.',
      });
      await teacher.post(path + '?epoch=0', { update: 'AAA=' }).expect(415);
      const b = new Board();
      await teacher
        .postBytes(`${path}?epoch=x`, b.addPage(), WHITEBOARD_UPDATE_CONTENT_TYPE)
        .expect(400);
      expect(await prisma.whiteboardUpdate.count()).toBe(0);
    });

    it('asks the page to load the board again when a change builds on one the server lacks', async () => {
      const session = await startLive();
      const b = await teacherBoard(session.id);
      b.draw('t1'); // lost on the way
      const res = await send(teacher, session.id, b.erase('t1')).expect(409);
      expect(res.body).toMatchObject({
        message: 'The whiteboard changed. Your page is loading it again.',
      });
      await send(teacher, session.id, new Board().addPage(), 7).expect(409);
    });

    it('needs no session ID from another school or a non-enrolled student', async () => {
      const session = await startLive();
      const b = await teacherBoard(session.id);
      const other = await member(schoolB.id, 'other@school.test', 'TEACHER');
      const outsider = await studentOf(schoolA.id, 'ben@school.test');
      for (const user of [other, outsider]) {
        await user.get(`/live-sessions/${session.id}/whiteboard`).expect(404);
        await send(user, session.id, b.draw('x')).expect(404);
        await user
          .patch(`/live-sessions/${session.id}/whiteboard`, { studentsCanDraw: true })
          .expect(404);
        await user.post(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(404);
      }
    });

    it('INT-10: a student removed from the class can no longer see or draw', async () => {
      const session = await startLive();
      await teacherBoard(session.id);
      await teacher
        .patch(`/live-sessions/${session.id}/whiteboard`, { studentsCanDraw: true })
        .expect(200);
      const a = new Board(await board(asha, session.id));
      const { enrollments } = (await teacher.get(`/classes/${klass.id}/enrollments`).expect(200))
        .body as ClassEnrollmentsResponse;
      const ashaEnrollment = enrollments.find((e) => e.student.email === 'asha@school.test')!;
      await teacher
        .post(`/classes/${klass.id}/enrollments/${ashaEnrollment.id}/remove`)
        .expect(204);
      await drainBackgroundWork();
      await asha.get(`/live-sessions/${session.id}/whiteboard`).expect(404);
      await send(asha, session.id, a.draw('a1')).expect(404);
    });

    it('refuses a student the teacher removed from the class session', async () => {
      const session = await startLive();
      await teacherBoard(session.id);
      await teacher
        .patch(`/live-sessions/${session.id}/whiteboard`, { studentsCanDraw: true })
        .expect(200);
      await teacher.post(`/live-sessions/${session.id}/participants/${ashaId}/remove`).expect(201);
      const a = new Board(await board(asha, session.id));
      const res = await send(asha, session.id, a.draw('a1')).expect(403);
      expect(res.body).toMatchObject({
        message:
          'The teacher removed you from this class. You can join again if the teacher lets you back in.',
      });
    });
  });

  // ── WB-05: reconnecting ──────────────────────────────────────────────

  describe('WB-05: a page that reconnects gets what it missed', () => {
    it('sends only the missing changes for the page’s board position', async () => {
      const session = await startLive();
      const t = await teacherBoard(session.id);
      const s = new Board(await board(asha, session.id));
      await send(teacher, session.id, t.draw('t1')).expect(204);
      await send(teacher, session.id, t.draw('t2')).expect(204);

      const missing = await board(asha, session.id, Y.encodeStateVector(s.doc));
      const whole = await board(asha, session.id);
      expect(missing.update.length).toBeLessThan(whole.update.length);
      s.receive(missing.update);
      expect(s.ids()).toEqual(['t1', 't2']);

      await asha.get(`/live-sessions/${session.id}/whiteboard?since=not*base64`).expect(400);
    });
  });

  // ── S17-3: saved copies ──────────────────────────────────────────────

  describe('S17-3: saved copies', () => {
    it('saves a copy and brings it back for everyone (keeping the board as it was)', async () => {
      const session = await startLive();
      const roomName = await roomOf(session.id);
      const t = await teacherBoard(session.id);
      await send(teacher, session.id, t.draw('t1')).expect(204);
      await asha.post(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(403);
      const copy = (
        (await teacher.post(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(201))
          .body as WhiteboardSnapshotResponse
      ).snapshot;
      expect(copy).toMatchObject({ createdByName: 'Ms Rao', automatic: false });
      expect(copy.sizeBytes).toBeGreaterThan(0);

      await send(teacher, session.id, t.draw('t2')).expect(204);
      await asha
        .post(`/live-sessions/${session.id}/whiteboard/snapshots/${copy.id}/restore`)
        .expect(403);
      media.reset();
      await teacher
        .post(`/live-sessions/${session.id}/whiteboard/snapshots/${copy.id}/restore`)
        .expect(204);
      expect(media.sent).toEqual([
        { roomName, topic: WHITEBOARD_TOPIC, payload: { type: 'reset', epoch: 1 } },
      ]);
      const after = await board(asha, session.id);
      expect(after.epoch).toBe(1);
      expect(new Board(after).ids()).toEqual(['t1']);

      // The board as it was is kept as a copy.
      const { snapshots } = (
        await teacher.get(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(200)
      ).body as WhiteboardSnapshotsResponse;
      expect(snapshots).toHaveLength(2);
      const kept = snapshots.find((s) => s.id !== copy.id)!;
      const keptState = await prisma.whiteboardSnapshot.findUniqueOrThrow({
        where: { id: kept.id },
      });
      const keptDoc = new Board();
      Y.applyUpdate(keptDoc.doc, keptState.state);
      expect(keptDoc.ids()).toEqual(['t1', 't2']);

      // Changes made on the old board are refused; the page loads the board again.
      await send(teacher, session.id, t.draw('t3'), 0).expect(409);
      const fresh = new Board(await board(teacher, session.id));
      await send(teacher, session.id, fresh.draw('t3'), 1).expect(204);

      expect(await prisma.auditLog.count({ where: { action: 'live.whiteboard.restore' } })).toBe(1);
      expect(await prisma.auditLog.count({ where: { action: 'live.whiteboard.save' } })).toBe(1);
      expect(await prisma.liveSessionEvent.count({ where: { type: 'WHITEBOARD_RESTORED' } })).toBe(
        1,
      );
    });

    it('refuses to save an empty board and a copy from another session', async () => {
      const session = await startLive();
      await teacher.post(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(409);
      await teacher
        .post(`/live-sessions/${session.id}/whiteboard/snapshots/nope/restore`)
        .expect(404);
    });

    it('folds the changes in and keeps a copy automatically when the class ends', async () => {
      const session = await startLive();
      const t = await teacherBoard(session.id);
      await send(teacher, session.id, t.draw('t1')).expect(204);
      await send(teacher, session.id, t.erase('t1')).expect(204);
      await send(teacher, session.id, t.draw('t2')).expect(204);
      await teacher.post(`/live-sessions/${session.id}/end`).expect(200);
      await drainBackgroundWork();

      expect(await prisma.whiteboardUpdate.count()).toBe(0);
      const doc = await prisma.whiteboardDocument.findFirstOrThrow();
      expect(doc.state).not.toBeNull();
      expect((await saved(asha, session.id)).ids()).toEqual(['t2']);
      const { snapshots } = (
        await teacher.get(`/live-sessions/${session.id}/whiteboard/snapshots`).expect(200)
      ).body as WhiteboardSnapshotsResponse;
      expect(snapshots).toEqual([
        expect.objectContaining({ automatic: true, createdByName: null }),
      ]);
      expect(await prisma.liveSessionEvent.count({ where: { type: 'WHITEBOARD_SAVED' } })).toBe(1);
    });
  });

  // ── D7: images ───────────────────────────────────────────────────────

  describe('D7: images', () => {
    const upload = (user: Client, id: string, content: Buffer, name: string, type?: string) =>
      user.upload(
        `/live-sessions/${id}/whiteboard/images`,
        {},
        { content, name, contentType: type },
      );

    it('lets the teacher upload an image that the class sees through the API', async () => {
      const session = await startLive();
      const png = sampleFiles.png();
      const res = await upload(teacher, session.id, png, 'diagram.png', 'image/png').expect(201);
      const { image } = res.body as WhiteboardImageResponse;
      expect(image.url).toBe(`/api/live-sessions/${session.id}/whiteboard/images/${image.fileId}`);

      const got = await asha
        .get(`/live-sessions/${session.id}/whiteboard/images/${image.fileId}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(got.headers['content-type']).toBe('image/png');
      expect(got.headers['cache-control']).toBe('private, max-age=300');
      expect(got.body).toEqual(png);
      const file = await prisma.file.findUniqueOrThrow({ where: { id: image.fileId } });
      expect(file).toMatchObject({ purpose: 'WHITEBOARD_IMAGE', classId: klass.id });

      const other = await member(schoolB.id, 'other@school.test', 'TEACHER');
      await other.get(`/live-sessions/${session.id}/whiteboard/images/${image.fileId}`).expect(404);
    });

    it('refuses students, other file types and files that are not what they say', async () => {
      const session = await startLive();
      await upload(asha, session.id, sampleFiles.png(), 'a.png', 'image/png').expect(403);
      let res = await upload(teacher, session.id, sampleFiles.png(), 'a.gif', 'image/gif').expect(
        415,
      );
      expect(res.body).toMatchObject({ message: 'Use a PNG, JPEG or WebP image.' });
      res = await upload(teacher, session.id, sampleFiles.pdf(), 'a.png', 'image/png').expect(415);
      await upload(teacher, session.id, Buffer.alloc(5 * 1024 * 1024 + 1), 'big.png').expect(413);
      expect(await prisma.file.count()).toBe(0);
    });

    it('does not serve other files of the class through the whiteboard', async () => {
      const session = await startLive();
      const material = await teacher
        .upload(
          `/classes/${klass.id}/materials`,
          { title: 'Notes' },
          {
            content: sampleFiles.png(),
            name: 'notes.png',
            contentType: 'image/png',
          },
        )
        .expect(201);
      const id = (material.body as { material: { id: string } }).material.id;
      await asha.get(`/live-sessions/${session.id}/whiteboard/images/${id}`).expect(404);
    });
  });
});
