import type {
  AttemptResponse,
  AttemptView,
  ClassDetail,
  ClassQuizzesResponse,
  ClassResponse,
  ClassResultsResponse,
  MyInvitationsResponse,
  MyResultsResponse,
  QuestionInput,
  QuizAttemptsResponse,
  QuizDetail,
  QuizResponse,
  StaffAttemptResponse,
  StudentQuizzesResponse,
  TeacherQuestion,
  TeacherQuizzesResponse,
} from '@dhiyora/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/** Three questions, 6 marks in all. The multiple-choice options get the IDs a, b, c. */
const QUESTIONS: QuestionInput[] = [
  {
    type: 'MULTIPLE_CHOICE',
    prompt: '2 + 2 = ?',
    marks: 2,
    options: ['3', '4', '5'],
    correctOption: 1,
  },
  { type: 'TRUE_FALSE', prompt: 'The Sun is a star.', marks: 1, correctAnswer: true },
  {
    type: 'SHORT_ANSWER',
    prompt: 'How do plants make food?',
    marks: 3,
    acceptedAnswers: ['Photosynthesis'],
  },
];

describe('Quizzes and results — Sprint 9 (integration, real PostgreSQL)', () => {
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

  async function createClass(owner: Client, schoolId: string, name = 'Science 8A') {
    return (
      (
        await owner
          .post(`/schools/${schoolId}/classes`, { name, joinRequiresApproval: false })
          .expect(201)
      ).body as ClassResponse
    ).class;
  }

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

  const quizUrl = (quizId = '', classId = klass.id) =>
    `/classes/${classId}/quizzes${quizId ? `/${quizId}` : ''}`;

  async function createQuiz(body: object = {}, owner = teacher) {
    const res = await owner
      .post(quizUrl(), { title: 'Science check', closesAt: inDays(7), ...body })
      .expect(201);
    return (res.body as QuizResponse).quiz;
  }

  async function addQuestion(quizId: string, question: QuestionInput, expected = 201) {
    const res = await teacher.post(`${quizUrl(quizId)}/questions`, question).expect(expected);
    return (res.body as QuizResponse).quiz;
  }

  /** A published quiz with the three standard questions. */
  async function publishedQuiz(body: object = {}) {
    const quiz = await createQuiz(body);
    for (const q of QUESTIONS) await addQuestion(quiz.id, q);
    const res = await teacher.post(`${quizUrl(quiz.id)}/publish`).expect(200);
    return (res.body as QuizResponse).quiz;
  }

  async function detail(user: Client, quizId: string, expected = 200) {
    return ((await user.get(quizUrl(quizId)).expect(expected)).body as QuizResponse).quiz;
  }

  async function start(user: Client, quizId: string, expected = 201) {
    return (
      (await user.post(`${quizUrl(quizId)}/attempts`).expect(expected)).body as AttemptResponse
    ).attempt;
  }

  /** Answers by question: index → answer. */
  function answersFor(quiz: QuizDetail, given: Record<number, string | boolean>) {
    const questions = quiz.questions!;
    return Object.fromEntries(
      Object.entries(given).map(([index, answer]) => [questions[Number(index)]!.id, answer]),
    );
  }

  function submit(user: Client, quizId: string, attemptId: string, answers: object = {}) {
    return user.post(`${quizUrl(quizId)}/attempts/${attemptId}/submit`, { answers });
  }

  function save(user: Client, quizId: string, attemptId: string, answers: object) {
    return user.put(`${quizUrl(quizId)}/attempts/${attemptId}/answers`, { answers });
  }

  async function attempts(user: Client, quizId: string) {
    return (await user.get(`${quizUrl(quizId)}/attempts`).expect(200)).body as QuizAttemptsResponse;
  }

  async function auditActions(): Promise<string[]> {
    return (await prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((l) => l.action);
  }

  async function closeQuiz(quizId: string) {
    await prisma.quiz.update({ where: { id: quizId }, data: { closesAt: minutesAgo(1) } });
  }

  // ── QUIZ-01 ──────────────────────────────────────────────────────────

  describe('QUIZ-01: create a quiz', () => {
    it('saves a draft with settings and questions of every type, then publishes it', async () => {
      const quiz = await createQuiz({
        description: 'Chapter 3',
        timeLimitMinutes: 20,
        maxAttempts: 2,
        opensAt: inDays(-1),
      });
      expect(quiz).toMatchObject({
        status: 'DRAFT',
        timeLimitMinutes: 20,
        maxAttempts: 2,
        availability: 'open',
        questionCount: 0,
        viewerRole: 'teach',
      });
      await teacher.post(`${quizUrl(quiz.id)}/publish`).expect(409); // no questions yet

      let saved = quiz;
      for (const q of QUESTIONS) saved = await addQuestion(quiz.id, q);
      expect(saved.questionCount).toBe(3);
      expect(saved.totalMarks).toBe(6);
      const [mc, tf, sa] = saved.questions! as [TeacherQuestion, TeacherQuestion, TeacherQuestion];
      expect(mc).toMatchObject({
        type: 'MULTIPLE_CHOICE',
        options: [
          { id: 'a', text: '3' },
          { id: 'b', text: '4' },
          { id: 'c', text: '5' },
        ],
        correctOptionId: 'b',
        position: 1,
      });
      expect(tf).toMatchObject({ type: 'TRUE_FALSE', correctAnswer: true });
      expect(sa).toMatchObject({ type: 'SHORT_ANSWER', acceptedAnswers: ['Photosynthesis'] });
      expect(await prisma.question.count({ where: { quizId: quiz.id } })).toBe(3);

      // Edit, move and remove questions while it is a draft.
      saved = (
        (
          await teacher
            .put(`${quizUrl(quiz.id)}/questions/${sa.id}`, {
              ...QUESTIONS[2],
              acceptedAnswers: ['Photosynthesis', 'photo synthesis'],
              marks: 4,
            })
            .expect(200)
        ).body as QuizResponse
      ).quiz;
      expect(saved.totalMarks).toBe(7);
      saved = (
        (
          await teacher
            .post(`${quizUrl(quiz.id)}/questions/${sa.id}/move`, { direction: 'up' })
            .expect(200)
        ).body as QuizResponse
      ).quiz;
      expect(saved.questions!.map((q) => q.id)).toEqual([mc.id, sa.id, tf.id]);
      saved = (
        (await teacher.delete(`${quizUrl(quiz.id)}/questions/${tf.id}`).expect(200))
          .body as QuizResponse
      ).quiz;
      expect(saved.questions!.map((q) => q.id)).toEqual([mc.id, sa.id]);

      const published = (
        (await teacher.post(`${quizUrl(quiz.id)}/publish`).expect(200)).body as QuizResponse
      ).quiz;
      expect(published).toMatchObject({ status: 'PUBLISHED', classId: klass.id });
      expect(published.publishedAt).not.toBeNull();
      const row = await prisma.quiz.findUniqueOrThrow({ where: { id: quiz.id } });
      expect(row).toMatchObject({
        schoolId: schoolA.id,
        classId: klass.id,
        timeLimitSeconds: 1200,
      });
      expect(await auditActions()).toEqual(
        expect.arrayContaining([
          'quiz.create',
          'quiz.question.add',
          'quiz.question.update',
          'quiz.question.remove',
          'quiz.publish',
        ]),
      );
    });

    it('validates quizzes and questions', async () => {
      await teacher.post(quizUrl(), { title: '' }).expect(400);
      await teacher.post(quizUrl(), { title: 'Q', maxAttempts: 6 }).expect(400);
      await teacher.post(quizUrl(), { title: 'Q', timeLimitMinutes: 301 }).expect(400);
      await teacher.post(quizUrl(), { title: 'Q', closesAt: inDays(-1) }).expect(400);
      await teacher
        .post(quizUrl(), { title: 'Q', opensAt: inDays(3), closesAt: inDays(2) })
        .expect(400);
      const quiz = await createQuiz({ closesAt: null });
      await addQuestion(quiz.id, { ...QUESTIONS[0]!, options: ['only one'] } as QuestionInput, 400);
      await addQuestion(quiz.id, { ...QUESTIONS[0]!, correctOption: 3 } as QuestionInput, 400);
      await addQuestion(quiz.id, { ...QUESTIONS[1]!, marks: 0 }, 400);
      await addQuestion(quiz.id, QUESTIONS[1]!);
      // A closing time is needed to publish.
      await teacher.post(`${quizUrl(quiz.id)}/publish`).expect(409);

      // At most 100 questions.
      await prisma.question.createMany({
        data: Array.from({ length: 99 }, (_, i) => ({
          quizId: quiz.id,
          type: 'TRUE_FALSE' as const,
          prompt: `Q${i}`,
          marks: 1,
          position: i + 2,
          correctAnswer: { value: true },
        })),
      });
      await addQuestion(quiz.id, QUESTIONS[1]!, 409);
    });
  });

  // ── QUIZ-02 ──────────────────────────────────────────────────────────

  describe('QUIZ-02: start a quiz', () => {
    it('an enrolled student sees published quizzes and starts an attempt', async () => {
      const draft = await createQuiz({ title: 'Hidden draft' });
      const quiz = await publishedQuiz({ timeLimitMinutes: 15 });
      await detail(student, draft.id, 404);

      const list = (await student.get('/me/quizzes').expect(200)).body as StudentQuizzesResponse;
      expect(list.quizzes.map((q) => q.id)).toEqual([quiz.id]);
      expect(list.quizzes[0]!.mine).toMatchObject({
        attempts: [],
        attemptsLeft: 1,
        canStart: true,
        bestScore: null,
      });
      const seen = await detail(student, quiz.id);
      expect(seen.questions).toBeNull();
      expect(seen.viewerRole).toBe('student');

      const attempt = await start(student, quiz.id);
      expect(attempt).toMatchObject({ status: 'IN_PROGRESS', attemptNumber: 1, score: null });
      expect(attempt.questions).toHaveLength(3);
      const deadline = new Date(attempt.deadlineAt!).getTime();
      const startedAt = new Date(attempt.startedAt).getTime();
      expect(deadline - startedAt).toBe(15 * 60_000);
      expect(Math.abs(new Date(attempt.serverNow).getTime() - Date.now())).toBeLessThan(5000);
      expect((await detail(student, quiz.id)).mine).toMatchObject({
        inProgressId: attempt.id,
        canStart: false,
      });
      expect(await auditActions()).toContain('quiz.attempt.start');
    });

    it('refuses before opening, after closing, for drafts and for students not in the class', async () => {
      const upcoming = await publishedQuiz({ opensAt: inDays(1), closesAt: inDays(2) });
      expect((await detail(student, upcoming.id)).availability).toBe('upcoming');
      const early = await student.post(`${quizUrl(upcoming.id)}/attempts`).expect(409);
      expect((early.body as { message: string }).message).toMatch(/not opened/);

      const closed = await publishedQuiz({ title: 'Closed' });
      await closeQuiz(closed.id);
      expect((await detail(student, closed.id)).mine!.canStart).toBe(false);
      await start(student, closed.id, 409);

      const draft = await createQuiz({ title: 'Draft' });
      await start(student, draft.id, 404);

      const otherClass = await createClass(teacher, schoolA.id, 'History 8A');
      const outsider = await enrolledStudent(otherClass, 'other.student@school.test');
      const open = await publishedQuiz({ title: 'Open' });
      await start(outsider, open.id, 404);
      await start(teacher, open.id, 403);
    });
  });

  // ── QUIZ-03 ──────────────────────────────────────────────────────────

  describe('QUIZ-03: submit a quiz', () => {
    it('never sends the correct answers to the student before the quiz closes', async () => {
      const quiz = await publishedQuiz();
      const attempt = await start(student, quiz.id);
      const responses: unknown[] = [
        attempt,
        await detail(student, quiz.id),
        (await student.get(quizUrl()).expect(200)).body,
        (await student.get('/me/quizzes').expect(200)).body,
        (await save(student, quiz.id, attempt.id, {}).expect(200)).body,
      ];
      const submitted = (
        (await submit(student, quiz.id, attempt.id).expect(200)).body as AttemptResponse
      ).attempt;
      responses.push(submitted);
      for (const body of responses) {
        const text = JSON.stringify(body);
        expect(text).not.toMatch(/correctOptionId|correctAnswer|acceptedAnswers|Photosynthesis/);
      }
      expect(submitted.review).toBeNull();
    });

    it('saves answers, marks them on the server and records the result', async () => {
      const quiz = await publishedQuiz();
      const full = await detail(teacher, quiz.id);
      const attempt = await start(student, quiz.id);

      // Autosave keeps answers; null clears one.
      let view = (
        (
          await save(student, quiz.id, attempt.id, answersFor(full, { 0: 'a', 1: false })).expect(
            200,
          )
        ).body as AttemptResponse
      ).attempt;
      expect(view.answers).toEqual(answersFor(full, { 0: 'a', 1: false }));
      view = (
        (
          await save(student, quiz.id, attempt.id, {
            ...answersFor(full, { 0: 'b' }),
            [full.questions![1]!.id]: null,
          }).expect(200)
        ).body as AttemptResponse
      ).attempt;
      expect(view.answers).toEqual(answersFor(full, { 0: 'b' }));

      // The browser cannot send a score: unknown fields are dropped, marks are computed here.
      const done = (
        (
          await student
            .post(`${quizUrl(quiz.id)}/attempts/${attempt.id}/submit`, {
              answers: answersFor(full, { 1: true, 2: '  photosynthesis ' }),
              score: 100,
              status: 'GRADED',
            })
            .expect(200)
        ).body as AttemptResponse
      ).attempt;
      expect(done).toMatchObject({ status: 'GRADED', score: 6, totalMarks: 6 });
      expect(done.submittedAt).not.toBeNull();

      const result = await prisma.result.findUniqueOrThrow({
        where: { quizAttemptId: attempt.id },
      });
      expect(result).toMatchObject({ source: 'QUIZ', classId: klass.id, schoolId: schoolA.id });
      expect(result.marks.toNumber()).toBe(6);
      expect(result.maxMarks.toNumber()).toBe(6);

      // Submitted attempts cannot change.
      await save(student, quiz.id, attempt.id, answersFor(full, { 0: 'c' })).expect(409);
      await submit(student, quiz.id, attempt.id).expect(409);
      expect(await auditActions()).toContain('quiz.attempt.submit');
    });

    it('rejects answers that do not fit the quiz', async () => {
      const quiz = await publishedQuiz();
      const full = await detail(teacher, quiz.id);
      const attempt = await start(student, quiz.id);
      await save(student, quiz.id, attempt.id, { notAQuestion: 'a' }).expect(400);
      await save(student, quiz.id, attempt.id, answersFor(full, { 0: 'z' })).expect(400);
      await save(student, quiz.id, attempt.id, answersFor(full, { 1: 'true' })).expect(400);
      await save(student, quiz.id, attempt.id, answersFor(full, { 2: false })).expect(400);
      await save(student, quiz.id, attempt.id, answersFor(full, { 2: 'x'.repeat(501) })).expect(
        400,
      );
    });

    it('S9-4: per-question results and correct answers appear once the quiz closes', async () => {
      const quiz = await publishedQuiz();
      const full = await detail(teacher, quiz.id);
      const attempt = await start(student, quiz.id);
      await submit(
        student,
        quiz.id,
        attempt.id,
        answersFor(full, { 0: 'b', 2: 'sunlight' }),
      ).expect(200);
      await closeQuiz(quiz.id);
      const view = (
        (await student.get(`${quizUrl(quiz.id)}/attempts/${attempt.id}`).expect(200))
          .body as AttemptResponse
      ).attempt;
      expect(view.score).toBe(2);
      expect(view.review).toEqual([
        {
          questionId: full.questions![0]!.id,
          marksAwarded: 2,
          correct: true,
          correctAnswer: '4',
          adjusted: false,
        },
        {
          questionId: full.questions![1]!.id,
          marksAwarded: 0,
          correct: false,
          correctAnswer: 'True',
          adjusted: false,
        },
        {
          questionId: full.questions![2]!.id,
          marksAwarded: 0,
          correct: false,
          correctAnswer: 'Photosynthesis',
          adjusted: false,
        },
      ]);
    });
  });

  // ── QUIZ-04 ──────────────────────────────────────────────────────────

  describe('QUIZ-04: attempt restrictions', () => {
    it('refuses attempts beyond the limit and a second attempt in progress; best score counts', async () => {
      const quiz = await publishedQuiz({ maxAttempts: 2 });
      const full = await detail(teacher, quiz.id);
      const first = await start(student, quiz.id);
      const busy = await student.post(`${quizUrl(quiz.id)}/attempts`).expect(409);
      expect((busy.body as { message: string }).message).toMatch(/in progress/);
      await submit(
        student,
        quiz.id,
        first.id,
        answersFor(full, { 0: 'b', 1: true, 2: 'photosynthesis' }),
      ).expect(200);

      const second = await start(student, quiz.id);
      expect(second.attemptNumber).toBe(2);
      await submit(student, quiz.id, second.id, answersFor(full, { 0: 'b' })).expect(200);
      const third = await student.post(`${quizUrl(quiz.id)}/attempts`).expect(409);
      expect((third.body as { message: string }).message).toMatch(/no attempts left/);

      const mine = (await detail(student, quiz.id)).mine!;
      expect(mine).toMatchObject({ attemptsLeft: 0, bestScore: 6, canStart: false });
      expect(mine.attempts.map((a) => a.score)).toEqual([6, 2]);
      const list = await attempts(teacher, quiz.id);
      expect(list.rows[0]).toMatchObject({ bestScore: 6 });
      expect(list.rows[0]!.attempts).toHaveLength(2);
    });

    it('two starts at the same moment create one attempt', async () => {
      const quiz = await publishedQuiz({ maxAttempts: 3 });
      const results = await Promise.all([
        student.post(`${quizUrl(quiz.id)}/attempts`),
        student.post(`${quizUrl(quiz.id)}/attempts`),
        student.post(`${quizUrl(quiz.id)}/attempts`),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(await prisma.quizAttempt.count({ where: { quizId: quiz.id } })).toBe(1);
    });

    it('nobody can use another student’s attempt', async () => {
      const quiz = await publishedQuiz();
      const attempt = await start(student, quiz.id);
      const classmate = await enrolledStudent(klass, 'classmate@school.test');
      await classmate.get(`${quizUrl(quiz.id)}/attempts/${attempt.id}`).expect(404);
      await save(classmate, quiz.id, attempt.id, {}).expect(404);
      await submit(classmate, quiz.id, attempt.id).expect(404);
      await classmate.get(`${quizUrl(quiz.id)}/attempts`).expect(404);
    });

    it('S9-2: after the time limit, answers are refused and the saved ones are submitted', async () => {
      const quiz = await publishedQuiz({ timeLimitMinutes: 10 });
      const full = await detail(teacher, quiz.id);
      const attempt = await start(student, quiz.id);
      await save(student, quiz.id, attempt.id, answersFor(full, { 0: 'b', 1: true })).expect(200);

      // 10 minutes and 5 seconds later: still within the 10-second network grace.
      await prisma.quizAttempt.update({
        where: { id: attempt.id },
        data: { startedAt: new Date(Date.now() - 605_000) },
      });
      await save(student, quiz.id, attempt.id, answersFor(full, { 2: 'photosynthesis' })).expect(
        200,
      );

      // 11 minutes later: too late.
      await prisma.quizAttempt.update({
        where: { id: attempt.id },
        data: { startedAt: minutesAgo(11) },
      });
      const late = await save(student, quiz.id, attempt.id, answersFor(full, { 0: 'a' })).expect(
        409,
      );
      expect((late.body as { message: string }).message).toMatch(/Time is up/);

      const row = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
      expect(row.status).toBe('GRADED');
      expect(row.score!.toNumber()).toBe(6);
      expect(row.submittedAt!.getTime()).toBe(row.startedAt.getTime() + 10 * 60_000);
      expect(await prisma.result.count({ where: { quizAttemptId: attempt.id } })).toBe(1);
      expect(await auditActions()).toContain('quiz.attempt.autosubmit');
    });

    it('S9-2: an attempt left open past the closing time is submitted when anyone reads it', async () => {
      const quiz = await publishedQuiz();
      const full = await detail(teacher, quiz.id);
      const attempt = await start(student, quiz.id);
      await save(student, quiz.id, attempt.id, answersFor(full, { 1: true })).expect(200);
      await closeQuiz(quiz.id);

      const list = await attempts(teacher, quiz.id);
      expect(list.rows[0]!.attempts[0]).toMatchObject({ status: 'GRADED', score: 1 });
      const view: AttemptView = (
        (await student.get(`${quizUrl(quiz.id)}/attempts/${attempt.id}`).expect(200))
          .body as AttemptResponse
      ).attempt;
      expect(view.status).toBe('GRADED');
      expect(view.review).not.toBeNull();
      expect(await prisma.result.count()).toBe(1);
    });
  });

  // ── S9-1: the teacher changes short-answer marks ──────────────────────

  describe('S9-1: changing short-answer marks', () => {
    async function submitted() {
      const quiz = await publishedQuiz();
      const full = await detail(teacher, quiz.id);
      const attempt = await start(student, quiz.id);
      await submit(
        student,
        quiz.id,
        attempt.id,
        answersFor(full, { 0: 'b', 2: 'Plants use sunlight' }),
      ).expect(200);
      return { quiz, full, attempt };
    }

    it('updates the score and the result; the student sees the new score', async () => {
      const { quiz, full, attempt } = await submitted();
      const saId = full.questions![2]!.id;
      const review = (
        (await teacher.get(`${quizUrl(quiz.id)}/attempts/${attempt.id}`).expect(200))
          .body as StaffAttemptResponse
      ).attempt;
      expect(review.score).toBe(2);
      expect(review.answers[saId]).toBe('Plants use sunlight');
      expect(review.results!.find((r) => r.questionId === saId)).toMatchObject({ marksAwarded: 0 });

      const changed = (
        (
          await teacher
            .put(`${quizUrl(quiz.id)}/attempts/${attempt.id}/marks`, { marks: { [saId]: 2.5 } })
            .expect(200)
        ).body as StaffAttemptResponse
      ).attempt;
      expect(changed).toMatchObject({ score: 4.5, adjusted: true });
      expect(changed.results!.find((r) => r.questionId === saId)).toMatchObject({
        marksAwarded: 2.5,
        adjusted: true,
        correct: false,
      });
      expect(
        (
          await prisma.result.findUniqueOrThrow({ where: { quizAttemptId: attempt.id } })
        ).marks.toNumber(),
      ).toBe(4.5);
      expect((await detail(student, quiz.id)).mine!.bestScore).toBe(4.5);
      expect(await auditActions()).toContain('quiz.attempt.mark');
    });

    it('only short answers, within their marks, after submitting', async () => {
      const { quiz, full, attempt } = await submitted();
      const url = `${quizUrl(quiz.id)}/attempts/${attempt.id}/marks`;
      await teacher.put(url, { marks: { [full.questions![0]!.id]: 0 } }).expect(400);
      await teacher.put(url, { marks: { [full.questions![2]!.id]: 3.5 } }).expect(400);
      await teacher.put(url, { marks: { [full.questions![2]!.id]: -1 } }).expect(400);
      await teacher.put(url, { marks: {} }).expect(400);

      const other = await publishedQuiz({ title: 'Other' });
      const otherFull = await detail(teacher, other.id);
      const open = await start(student, other.id);
      await teacher
        .put(`${quizUrl(other.id)}/attempts/${open.id}/marks`, {
          marks: { [otherFull.questions![2]!.id]: 1 },
        })
        .expect(409);
    });
  });

  // ── S9-5: lifecycle ──────────────────────────────────────────────────

  describe('S9-5: editing and deleting', () => {
    it('published quizzes keep their questions and settings; title, description and closing time can change', async () => {
      const quiz = await publishedQuiz();
      const full = await detail(teacher, quiz.id);
      await addQuestion(quiz.id, QUESTIONS[1]!, 409);
      await teacher
        .put(`${quizUrl(quiz.id)}/questions/${full.questions![0]!.id}`, QUESTIONS[0]!)
        .expect(409);
      await teacher.delete(`${quizUrl(quiz.id)}/questions/${full.questions![0]!.id}`).expect(409);
      await teacher.patch(quizUrl(quiz.id), { maxAttempts: 3 }).expect(409);
      await teacher.patch(quizUrl(quiz.id), { timeLimitMinutes: 5 }).expect(409);
      await teacher.patch(quizUrl(quiz.id), { closesAt: null }).expect(400);
      await teacher.patch(quizUrl(quiz.id), { closesAt: inDays(-1) }).expect(400);
      const updated = (
        (
          await teacher
            .patch(quizUrl(quiz.id), {
              title: 'Science check (revised)',
              description: 'Now with hints',
              closesAt: inDays(10),
              maxAttempts: 1,
            })
            .expect(200)
        ).body as QuizResponse
      ).quiz;
      expect(updated).toMatchObject({ title: 'Science check (revised)', maxAttempts: 1 });
      expect(await auditActions()).toContain('quiz.update');
    });

    it('back to draft only before anyone starts; only drafts are deleted', async () => {
      const quiz = await publishedQuiz();
      await teacher.delete(quizUrl(quiz.id)).expect(409);
      await teacher.post(`${quizUrl(quiz.id)}/unpublish`).expect(200);
      await detail(student, quiz.id, 404);
      await teacher.delete(quizUrl(quiz.id)).expect(204);
      expect(await prisma.quiz.findUnique({ where: { id: quiz.id } })).toBeNull();
      expect(await prisma.question.count({ where: { quizId: quiz.id } })).toBe(0);

      const started = await publishedQuiz({ title: 'Started' });
      await start(student, started.id);
      const res = await teacher.post(`${quizUrl(started.id)}/unpublish`).expect(409);
      expect((res.body as { message: string }).message).toMatch(/already started/);
      expect(await auditActions()).toEqual(
        expect.arrayContaining(['quiz.unpublish', 'quiz.delete']),
      );
    });
  });

  // ── Access ───────────────────────────────────────────────────────────

  describe('access and tenant isolation', () => {
    it('CLS-05: another school sees nothing', async () => {
      const quiz = await publishedQuiz();
      const attempt = await start(student, quiz.id);
      const outsiderTeacher = await member(schoolB.id, 'teacher.b@school.test', 'TEACHER');
      const outsiderAdmin = await member(schoolB.id, 'admin.b@school.test', 'ADMIN');
      for (const outsider of [outsiderTeacher, outsiderAdmin]) {
        await outsider.get(quizUrl()).expect(404);
        await outsider.get(quizUrl(quiz.id)).expect(404);
        await outsider.get(`${quizUrl(quiz.id)}/attempts`).expect(404);
        await outsider.get(`${quizUrl(quiz.id)}/attempts/${attempt.id}`).expect(404);
        await outsider.post(quizUrl(), { title: 'X' }).expect(404);
        await outsider.patch(quizUrl(quiz.id), { title: 'X' }).expect(404);
        await outsider.get(`/classes/${klass.id}/results`).expect(404);
      }
      expect(
        (
          (await outsiderTeacher.get('/me/teaching-quizzes').expect(200))
            .body as TeacherQuizzesResponse
        ).quizzes,
      ).toEqual([]);
    });

    it('students cannot manage or review; school administrators view but cannot change', async () => {
      const quiz = await publishedQuiz();
      const full = await detail(teacher, quiz.id);
      const attempt = await start(student, quiz.id);
      await submit(student, quiz.id, attempt.id).expect(200);

      await student.post(quizUrl(), { title: 'X' }).expect(404);
      await student.patch(quizUrl(quiz.id), { title: 'X' }).expect(404);
      await student.post(`${quizUrl(quiz.id)}/unpublish`).expect(404);
      await student.post(`${quizUrl(quiz.id)}/questions`, QUESTIONS[1]).expect(404);
      await student.get(`${quizUrl(quiz.id)}/attempts`).expect(404);
      await student
        .put(`${quizUrl(quiz.id)}/attempts/${attempt.id}/marks`, {
          marks: { [full.questions![2]!.id]: 3 },
        })
        .expect(404);
      await student.get(`/classes/${klass.id}/results`).expect(404);

      const admin = await member(schoolA.id, 'admin@school.test', 'ADMIN');
      const seen = (await admin.get(quizUrl()).expect(200)).body as ClassQuizzesResponse;
      expect(seen.viewerRole).toBe('administer');
      expect((await attempts(admin, quiz.id)).rows).toHaveLength(1);
      await admin.get(`${quizUrl(quiz.id)}/attempts/${attempt.id}`).expect(200);
      await admin.get(`/classes/${klass.id}/results`).expect(200);
      await admin.post(quizUrl(), { title: 'X' }).expect(404);
      await admin
        .put(`${quizUrl(quiz.id)}/attempts/${attempt.id}/marks`, {
          marks: { [full.questions![2]!.id]: 3 },
        })
        .expect(404);
      await start(admin, quiz.id, 403);
    });

    it('a removed student loses access; their attempts stay for the teacher', async () => {
      const quiz = await publishedQuiz();
      const attempt = await start(student, quiz.id);
      await prisma.enrollment.updateMany({
        where: { classId: klass.id, student: { user: { email: 'student@school.test' } } },
        data: { status: 'REMOVED' },
      });
      await detail(student, quiz.id, 404);
      await save(student, quiz.id, attempt.id, {}).expect(404);
      expect(
        ((await student.get('/me/quizzes').expect(200)).body as StudentQuizzesResponse).quizzes,
      ).toEqual([]);
      const list = await attempts(teacher, quiz.id);
      expect(list.rows).toHaveLength(1);
      expect(list.rows[0]!.student).toMatchObject({ name: 'student', enrolled: false });
    });

    it('archived classes are read-only', async () => {
      const quiz = await publishedQuiz();
      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      await teacher.post(quizUrl(), { title: 'X' }).expect(409);
      await start(student, quiz.id, 409);
      expect((await detail(student, quiz.id)).mine!.canStart).toBe(false);
    });
  });

  // ── S9-6: results ────────────────────────────────────────────────────

  describe('S9-6: results', () => {
    it('shows returned assignment marks and the best quiz score to the teacher and the student', async () => {
      // An assignment, returned with 8 / 10.
      const assignment = (
        (
          await teacher
            .post(`/classes/${klass.id}/assignments`, {
              title: 'Essay',
              maxMarks: 10,
              dueAt: inDays(3),
            })
            .expect(201)
        ).body as { assignment: { id: string } }
      ).assignment;
      await teacher.post(`/classes/${klass.id}/assignments/${assignment.id}/publish`).expect(200);
      const handIn = await student
        .uploadMany(`/classes/${klass.id}/assignments/${assignment.id}/submission`, {
          textAnswer: 'My essay',
        })
        .expect(200);
      const submissionId = (handIn.body as { submission: { id: string } }).submission.id;
      await teacher
        .put(
          `/classes/${klass.id}/assignments/${assignment.id}/submissions/${submissionId}/grade`,
          {
            marks: 8,
            feedback: null,
            returnToStudent: true,
          },
        )
        .expect(200);

      // A quiz taken twice: 2, then 6 out of 6.
      const quiz = await publishedQuiz({ maxAttempts: 2 });
      const full = await detail(teacher, quiz.id);
      const first = await start(student, quiz.id);
      await submit(student, quiz.id, first.id, answersFor(full, { 0: 'b' })).expect(200);
      const second = await start(student, quiz.id);
      await submit(
        student,
        quiz.id,
        second.id,
        answersFor(full, { 0: 'b', 1: true, 2: 'photosynthesis' }),
      ).expect(200);

      // A classmate with nothing yet.
      await enrolledStudent(klass, 'classmate@school.test');

      const table = (await teacher.get(`/classes/${klass.id}/results`).expect(200))
        .body as ClassResultsResponse;
      expect(table.items.map((i) => [i.kind, i.title, i.maxMarks])).toEqual([
        ['assignment', 'Essay', 10],
        ['quiz', 'Science check', 6],
      ]);
      expect(table.rows.map((r) => [r.student.name, r.marks])).toEqual([
        ['classmate', { [assignment.id]: null, [quiz.id]: null }],
        ['student', { [assignment.id]: 8, [quiz.id]: 6 }],
      ]);

      const mine = (await student.get('/me/results').expect(200)).body as MyResultsResponse;
      expect(mine.classes).toHaveLength(1);
      expect(mine.classes[0]!.results.map((r) => [r.kind, r.title, r.marks, r.maxMarks])).toEqual([
        ['assignment', 'Essay', 8, 10],
        ['quiz', 'Science check', 6, 6],
      ]);
    });

    it('graded but unreturned assignment work is not a result yet', async () => {
      const assignment = (
        (
          await teacher
            .post(`/classes/${klass.id}/assignments`, { title: 'Essay', maxMarks: 10 })
            .expect(201)
        ).body as { assignment: { id: string } }
      ).assignment;
      await teacher.post(`/classes/${klass.id}/assignments/${assignment.id}/publish`).expect(200);
      const handIn = await student
        .uploadMany(`/classes/${klass.id}/assignments/${assignment.id}/submission`, {
          textAnswer: 'x',
        })
        .expect(200);
      const submissionId = (handIn.body as { submission: { id: string } }).submission.id;
      await teacher
        .put(
          `/classes/${klass.id}/assignments/${assignment.id}/submissions/${submissionId}/grade`,
          {
            marks: 8,
            feedback: null,
            returnToStudent: false,
          },
        )
        .expect(200);
      const mine = (await student.get('/me/results').expect(200)).body as MyResultsResponse;
      expect(mine.classes[0]!.results).toEqual([]);
      const table = (await teacher.get(`/classes/${klass.id}/results`).expect(200))
        .body as ClassResultsResponse;
      expect(table.rows[0]!.marks[assignment.id]).toBeNull();
    });
  });
});
