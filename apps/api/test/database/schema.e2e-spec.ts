import { Prisma, type PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import {
  createClass,
  createSchool,
  createSchoolWithClass,
  createStudent,
  createTeacher,
  createUser,
} from '../factories.js';

const UNIQUE_VIOLATION = { code: 'P2002' };
const FOREIGN_KEY_VIOLATION = { code: 'P2003' };

describe('Database schema (integration, real PostgreSQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('identity and sessions', () => {
    it('stores the Google subject ID and links it to one user', async () => {
      const user = await createUser(prisma);
      await prisma.externalAccount.create({
        data: {
          userId: user.id,
          provider: 'GOOGLE',
          providerSubject: 'google-sub-1',
          email: user.email,
        },
      });
      const found = await prisma.externalAccount.findUnique({
        where: {
          provider_providerSubject: { provider: 'GOOGLE', providerSubject: 'google-sub-1' },
        },
        include: { user: true },
      });
      expect(found?.user.id).toBe(user.id);
    });

    it('rejects linking the same Google subject ID twice', async () => {
      const a = await createUser(prisma);
      const b = await createUser(prisma);
      await prisma.externalAccount.create({
        data: { userId: a.id, provider: 'GOOGLE', providerSubject: 'same-sub', email: a.email },
      });
      await expect(
        prisma.externalAccount.create({
          data: { userId: b.id, provider: 'GOOGLE', providerSubject: 'same-sub', email: b.email },
        }),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('rejects duplicate user emails', async () => {
      await prisma.user.create({ data: { email: 'dup@example.test', name: 'A' } });
      await expect(
        prisma.user.create({ data: { email: 'dup@example.test', name: 'B' } }),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('deletes sessions and external accounts when a user is deleted', async () => {
      const user = await createUser(prisma);
      await prisma.session.create({
        data: { userId: user.id, tokenHash: 'hash-1', expiresAt: new Date(Date.now() + 60_000) },
      });
      await prisma.externalAccount.create({
        data: { userId: user.id, provider: 'GOOGLE', providerSubject: 'sub-x', email: user.email },
      });
      await prisma.user.delete({ where: { id: user.id } });
      expect(await prisma.session.count()).toBe(0);
      expect(await prisma.externalAccount.count()).toBe(0);
    });

    it('rejects duplicate session token hashes', async () => {
      const user = await createUser(prisma);
      const data = { userId: user.id, tokenHash: 'same-hash', expiresAt: new Date() };
      await prisma.session.create({ data });
      await expect(prisma.session.create({ data })).rejects.toMatchObject(UNIQUE_VIOLATION);
    });
  });

  describe('roles', () => {
    async function adminRole() {
      return prisma.role.create({ data: { name: 'ADMIN', description: 'Administrator' } });
    }

    it('allows a platform-wide role only once per user (partial unique index)', async () => {
      const user = await createUser(prisma);
      const role = await adminRole();
      await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId: null } });
      await expect(
        prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId: null } }),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('allows the same role in different schools but not twice in one school', async () => {
      const user = await createUser(prisma);
      const role = await adminRole();
      const schoolA = await createSchool(prisma, 'A');
      const schoolB = await createSchool(prisma, 'B');
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id, schoolId: schoolA.id },
      });
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id, schoolId: schoolB.id },
      });
      await expect(
        prisma.userRole.create({
          data: { userId: user.id, roleId: role.id, schoolId: schoolA.id },
        }),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });
  });

  describe('schools, profiles and classes', () => {
    it('links a class to the correct school and teacher (CLS-01 data model)', async () => {
      const { school, teacher, klass } = await createSchoolWithClass(prisma);
      const found = await prisma.class.findUniqueOrThrow({
        where: { id: klass.id },
        include: { school: true, teacher: { include: { user: true } } },
      });
      expect(found.school.id).toBe(school.id);
      expect(found.teacher.id).toBe(teacher.id);
    });

    it('rejects duplicate class codes (CLS-02 data model)', async () => {
      const { school, teacher, klass } = await createSchoolWithClass(prisma);
      await expect(
        prisma.class.create({
          data: {
            schoolId: school.id,
            teacherId: teacher.id,
            name: 'Other',
            classCode: klass.classCode,
          },
        }),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('rejects a class whose teacher belongs to a different school (tenant isolation)', async () => {
      const schoolA = await createSchool(prisma, 'A');
      const schoolB = await createSchool(prisma, 'B');
      const teacherB = await createTeacher(prisma, schoolB.id);
      await expect(createClass(prisma, schoolA.id, teacherB.id)).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
    });

    it('allows only one teacher profile per user per school', async () => {
      const school = await createSchool(prisma);
      const user = await createUser(prisma);
      await prisma.teacherProfile.create({ data: { userId: user.id, schoolId: school.id } });
      await expect(
        prisma.teacherProfile.create({ data: { userId: user.id, schoolId: school.id } }),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('prevents deleting a school that still has classes', async () => {
      const { school } = await createSchoolWithClass(prisma);
      await expect(prisma.school.delete({ where: { id: school.id } })).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
    });
  });

  describe('enrollment', () => {
    it('enrolls a student in a class of the same school', async () => {
      const { school, student, klass } = await createSchoolWithClass(prisma);
      const enrollment = await prisma.enrollment.create({
        data: { schoolId: school.id, classId: klass.id, studentId: student.id },
      });
      expect(enrollment.status).toBe('PENDING');
    });

    it('prevents duplicate enrollment of a student in the same class', async () => {
      const { school, student, klass } = await createSchoolWithClass(prisma);
      const data = { schoolId: school.id, classId: klass.id, studentId: student.id };
      await prisma.enrollment.create({ data });
      await expect(prisma.enrollment.create({ data })).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('rejects enrolling a student from another school (tenant isolation)', async () => {
      const { school, klass } = await createSchoolWithClass(prisma, 'A');
      const otherSchool = await createSchool(prisma, 'B');
      const outsider = await createStudent(prisma, otherSchool.id);
      await expect(
        prisma.enrollment.create({
          data: { schoolId: school.id, classId: klass.id, studentId: outsider.id },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    });

    it('rejects an enrollment labelled with a school that does not own the class', async () => {
      const { klass, student } = await createSchoolWithClass(prisma, 'A');
      const otherSchool = await createSchool(prisma, 'B');
      await expect(
        prisma.enrollment.create({
          data: { schoolId: otherSchool.id, classId: klass.id, studentId: student.id },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    });

    it('prevents deleting a class that has enrollments', async () => {
      const { school, student, klass } = await createSchoolWithClass(prisma);
      await prisma.enrollment.create({
        data: { schoolId: school.id, classId: klass.id, studentId: student.id },
      });
      await expect(prisma.class.delete({ where: { id: klass.id } })).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
    });
  });

  describe('assignments and submissions', () => {
    async function setup() {
      const ctx = await createSchoolWithClass(prisma);
      const assignment = await prisma.assignment.create({
        data: {
          schoolId: ctx.school.id,
          classId: ctx.klass.id,
          createdById: ctx.teacher.id,
          title: 'Algebra worksheet',
          instructions: 'Solve all questions.',
          maxMarks: new Prisma.Decimal('20'),
        },
      });
      return { ...ctx, assignment };
    }

    it('creates assignments as DRAFT by default', async () => {
      const { assignment } = await setup();
      expect(assignment.status).toBe('DRAFT');
    });

    it('allows one submission per student per assignment', async () => {
      const { school, student, assignment } = await setup();
      const data = {
        schoolId: school.id,
        assignmentId: assignment.id,
        studentId: student.id,
        status: 'SUBMITTED' as const,
      };
      await prisma.submission.create({ data });
      await expect(prisma.submission.create({ data })).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('stores fractional marks exactly', async () => {
      const { school, student, assignment } = await setup();
      const submission = await prisma.submission.create({
        data: {
          schoolId: school.id,
          assignmentId: assignment.id,
          studentId: student.id,
          status: 'GRADED',
          marks: new Prisma.Decimal('17.5'),
        },
      });
      const stored = await prisma.submission.findUniqueOrThrow({ where: { id: submission.id } });
      expect(stored.marks?.toString()).toBe('17.5');
    });

    it('rejects a submission from a student of another school', async () => {
      const { school, assignment } = await setup();
      const otherSchool = await createSchool(prisma, 'Other');
      const outsider = await createStudent(prisma, otherSchool.id);
      await expect(
        prisma.submission.create({
          data: {
            schoolId: school.id,
            assignmentId: assignment.id,
            studentId: outsider.id,
            status: 'SUBMITTED',
          },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    });
  });

  describe('quizzes', () => {
    async function setupQuiz() {
      const ctx = await createSchoolWithClass(prisma);
      const quiz = await prisma.quiz.create({
        data: {
          schoolId: ctx.school.id,
          classId: ctx.klass.id,
          createdById: ctx.teacher.id,
          title: 'Unit 1 quiz',
          timeLimitSeconds: 600,
          questions: {
            create: [
              {
                type: 'MULTIPLE_CHOICE',
                prompt: '2 + 2 = ?',
                options: [
                  { id: 'a', text: '3' },
                  { id: 'b', text: '4' },
                ],
                correctAnswer: 'b',
                marks: new Prisma.Decimal('1'),
                position: 1,
              },
              {
                type: 'TRUE_FALSE',
                prompt: 'Zero is even.',
                correctAnswer: true,
                marks: new Prisma.Decimal('1'),
                position: 2,
              },
            ],
          },
        },
      });
      return { ...ctx, quiz };
    }

    it('saves a quiz with its questions (QUIZ-01 data model)', async () => {
      const { quiz } = await setupQuiz();
      const questions = await prisma.question.findMany({
        where: { quizId: quiz.id },
        orderBy: { position: 'asc' },
      });
      expect(questions.map((q) => q.type)).toEqual(['MULTIPLE_CHOICE', 'TRUE_FALSE']);
    });

    it('rejects a duplicate attempt number for the same student', async () => {
      const { school, student, quiz } = await setupQuiz();
      const data = {
        schoolId: school.id,
        quizId: quiz.id,
        studentId: student.id,
        attemptNumber: 1,
      };
      await prisma.quizAttempt.create({ data });
      await expect(prisma.quizAttempt.create({ data })).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('deletes questions when a draft quiz is deleted', async () => {
      const { quiz } = await setupQuiz();
      await prisma.quiz.delete({ where: { id: quiz.id } });
      expect(await prisma.question.count()).toBe(0);
    });

    it('prevents deleting a quiz that has attempts', async () => {
      const { school, student, quiz } = await setupQuiz();
      await prisma.quizAttempt.create({
        data: { schoolId: school.id, quizId: quiz.id, studentId: student.id, attemptNumber: 1 },
      });
      await expect(prisma.quiz.delete({ where: { id: quiz.id } })).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
    });
  });

  describe('attendance, files, notifications, audit', () => {
    it('allows one attendance record per student per class per date', async () => {
      const { school, teacher, student, klass } = await createSchoolWithClass(prisma);
      const data = {
        schoolId: school.id,
        classId: klass.id,
        studentId: student.id,
        date: new Date('2026-11-28'),
        status: 'PRESENT' as const,
        markedById: teacher.userId,
      };
      await prisma.attendance.create({ data });
      await expect(prisma.attendance.create({ data })).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('stores file metadata with a unique storage key, private by default', async () => {
      const { school, teacher, klass } = await createSchoolWithClass(prisma);
      const data = {
        schoolId: school.id,
        ownerId: teacher.userId,
        classId: klass.id,
        purpose: 'STUDY_MATERIAL' as const,
        storageKey: 'schools/x/classes/y/notes.pdf',
        originalName: 'notes.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      };
      const file = await prisma.file.create({ data });
      expect(file.visibility).toBe('PRIVATE');
      await expect(prisma.file.create({ data })).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('persists notification read status (NOT-02 data model)', async () => {
      const user = await createUser(prisma);
      const notification = await prisma.notification.create({
        data: { userId: user.id, type: 'ASSIGNMENT_PUBLISHED', payload: { assignmentId: 'a1' } },
      });
      expect(notification.readAt).toBeNull();
      const readAt = new Date();
      await prisma.notification.update({ where: { id: notification.id }, data: { readAt } });
      const stored = await prisma.notification.findUniqueOrThrow({
        where: { id: notification.id },
      });
      expect(stored.readAt?.toISOString()).toBe(readAt.toISOString());
    });

    it('keeps audit history when the actor is deleted', async () => {
      const actor = await createUser(prisma);
      const log = await prisma.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'user.suspend',
          entityType: 'User',
          entityId: 'u1',
          after: { status: 'SUSPENDED' },
        },
      });
      await prisma.user.delete({ where: { id: actor.id } });
      const stored = await prisma.auditLog.findUniqueOrThrow({ where: { id: log.id } });
      expect(stored.actorId).toBeNull();
      expect(stored.action).toBe('user.suspend');
    });
  });

  // ── Layer 2: Dhiyora Classroom (Sprint 13, S13-1) ───────────────────

  describe('live classes (Layer 2 data model)', () => {
    const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000);

    async function liveSession(
      prisma: PrismaClient,
      owner: Awaited<ReturnType<typeof createSchoolWithClass>>,
      data: Partial<Prisma.LiveSessionUncheckedCreateInput> = {},
    ) {
      return prisma.liveSession.create({
        data: {
          schoolId: owner.school.id,
          classId: owner.klass.id,
          hostId: owner.teacher.id,
          title: 'Revision',
          scheduledStartAt: inHours(1),
          scheduledEndAt: inHours(2),
          roomName: `dhiyora-${Math.random().toString(36).slice(2)}`,
          ...data,
        },
      });
    }

    it('links a live session to its class, school and teacher (INT-01 data model)', async () => {
      const owner = await createSchoolWithClass(prisma, 'A');
      const session = await liveSession(prisma, owner);
      expect(session).toMatchObject({ status: 'SCHEDULED', recordingEnabled: false });
      const stored = await prisma.liveSession.findUniqueOrThrow({
        where: { id: session.id },
        include: { class: true, host: true },
      });
      expect(stored.class.id).toBe(owner.klass.id);
      expect(stored.host.id).toBe(owner.teacher.id);
    });

    it('rejects a live session of another school’s class or teacher (tenant isolation)', async () => {
      const a = await createSchoolWithClass(prisma, 'A');
      const b = await createSchoolWithClass(prisma, 'B');
      await expect(liveSession(prisma, a, { schoolId: b.school.id })).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
      await expect(liveSession(prisma, a, { hostId: b.teacher.id })).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
    });

    it('allows one live session at a time per class (partial unique index)', async () => {
      const owner = await createSchoolWithClass(prisma, 'A');
      await liveSession(prisma, owner, { status: 'LIVE' });
      await liveSession(prisma, owner, { status: 'ENDED' });
      await liveSession(prisma, owner, { status: 'SCHEDULED' });
      await expect(liveSession(prisma, owner, { status: 'LIVE' })).rejects.toMatchObject(
        UNIQUE_VIOLATION,
      );
    });

    it('rejects duplicate room names', async () => {
      const owner = await createSchoolWithClass(prisma, 'A');
      await liveSession(prisma, owner, { roomName: 'dhiyora-same' });
      await expect(liveSession(prisma, owner, { roomName: 'dhiyora-same' })).rejects.toMatchObject(
        UNIQUE_VIOLATION,
      );
    });

    it('keeps one participant row per person and session, and one record per webhook event', async () => {
      const owner = await createSchoolWithClass(prisma, 'A');
      const session = await liveSession(prisma, owner);
      const data = {
        schoolId: owner.school.id,
        liveSessionId: session.id,
        userId: owner.student.userId,
        role: 'STUDENT' as const,
      };
      await prisma.liveSessionParticipant.create({ data });
      await expect(prisma.liveSessionParticipant.create({ data })).rejects.toMatchObject(
        UNIQUE_VIOLATION,
      );
      const event = {
        schoolId: owner.school.id,
        liveSessionId: session.id,
        type: 'PARTICIPANT_JOINED' as const,
        externalId: 'EV_1',
      };
      await prisma.liveSessionEvent.create({ data: event });
      await expect(prisma.liveSessionEvent.create({ data: event })).rejects.toMatchObject(
        UNIQUE_VIOLATION,
      );
    });

    it('stores chat, whiteboards and recordings against the session, within its school', async () => {
      const owner = await createSchoolWithClass(prisma, 'A');
      const other = await createSchool(prisma, 'B');
      const session = await liveSession(prisma, owner);
      const schoolId = owner.school.id;

      await prisma.classroomMessage.create({
        data: { schoolId, liveSessionId: session.id, senderId: owner.student.userId, body: 'Hi' },
      });
      const board = await prisma.whiteboardDocument.create({
        data: { schoolId, liveSessionId: session.id, title: 'Board 1' },
      });
      await prisma.whiteboardSnapshot.create({
        data: { schoolId, documentId: board.id, state: Buffer.from([1, 2, 3]) },
      });
      const recording = await prisma.recording.create({
        data: { schoolId, classId: owner.klass.id, liveSessionId: session.id },
      });
      expect(recording).toMatchObject({ status: 'RECORDING', visibility: 'PRIVATE' });
      await prisma.recordingAccess.create({
        data: { schoolId, recordingId: recording.id, userId: owner.student.userId },
      });

      // Each of them refuses a school that does not own the session.
      await expect(
        prisma.classroomMessage.create({
          data: {
            schoolId: other.id,
            liveSessionId: session.id,
            senderId: owner.student.userId,
            body: 'Hi',
          },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
      await expect(
        prisma.whiteboardDocument.create({
          data: { schoolId: other.id, liveSessionId: session.id, title: 'Board 2' },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
      await expect(
        prisma.whiteboardSnapshot.create({
          data: { schoolId: other.id, documentId: board.id, state: Buffer.from([1]) },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
      await expect(
        prisma.recording.create({
          data: { schoolId: other.id, classId: owner.klass.id, liveSessionId: session.id },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
      await expect(
        prisma.recordingAccess.create({
          data: { schoolId: other.id, recordingId: recording.id, userId: owner.teacher.userId },
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    });

    it('prevents deleting a class or session that has live class history', async () => {
      const owner = await createSchoolWithClass(prisma, 'A');
      const session = await liveSession(prisma, owner);
      await prisma.liveSessionEvent.create({
        data: { schoolId: owner.school.id, liveSessionId: session.id, type: 'SCHEDULED' },
      });
      await expect(prisma.class.delete({ where: { id: owner.klass.id } })).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
      await expect(prisma.liveSession.delete({ where: { id: session.id } })).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
    });
  });
});
