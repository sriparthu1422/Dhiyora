import type {
  AttemptView,
  AuthUser,
  QuizAnswer,
  QuizAnswers,
  QuizAttemptRow,
  QuizAttemptsResponse,
  StaffAttemptDetail,
} from '@dhiyora/types';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { ClassAccessService } from '../classes/class-access.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type AttemptWithQuiz, QuizMarkingService } from './quiz-marking.service.js';
import {
  acceptsAnswers,
  adjustMarks,
  attemptDeadline,
  bestScore,
  canReview,
  fitsQuestion,
  startRefusal,
} from './quiz-rules.js';
import {
  answersOf,
  marksOf,
  questionResults,
  type QuizRow,
  scoreOfRow,
  toMarkable,
  toStaffAttemptSummary,
  toStudentQuestion,
  toTeacherQuestion,
  totalMarksOf,
} from './quiz-views.js';
import { QuizzesService } from './quizzes.service.js';

const ATTEMPT_NOT_FOUND = 'Attempt not found';
const TIME_UP = 'Time is up. Your saved answers were submitted.';
const ALREADY_SUBMITTED = 'This attempt has already been submitted.';
const ALREADY_STARTED = 'You already have an attempt in progress. Reload the page.';
const CHANGED_MEANWHILE = 'This attempt was changed in the meantime. Reload and try again.';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Quiz attempts (QUIZ-02 to QUIZ-04). Timing, attempt limits and marks are decided here on the
 * server; the browser only sends the student's answers and the teacher's mark changes.
 */
@Injectable()
export class QuizAttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly quizzes: QuizzesService,
    private readonly marking: QuizMarkingService,
    private readonly audit: AuditService,
  ) {}

  // ── Student ──────────────────────────────────────────────────────────

  /** QUIZ-02 / QUIZ-04: an enrolled student starts an attempt while the quiz is open. */
  async start(
    actor: AuthUser,
    classId: string,
    quizId: string,
    context: RequestContext,
  ): Promise<AttemptView> {
    const { klass, quiz, profileId } = await this.forStudent(actor, classId, quizId);
    if (klass.archivedAt) {
      throw new ConflictException('This class is archived, so quizzes can no longer be taken.');
    }
    const where = { quizId: quiz.id, studentId: profileId };
    await this.marking.finishOverdue(where);
    const attempts = await this.prisma.quizAttempt.findMany({ where });
    const now = new Date();
    const refusal = startRefusal({
      now,
      opensAt: quiz.opensAt,
      closesAt: quiz.closesAt,
      maxAttempts: quiz.maxAttempts,
      attemptsUsed: attempts.length,
      inProgress: attempts.some((a) => a.status === 'IN_PROGRESS'),
    });
    if (refusal) throw new ConflictException(refusal);

    let attemptId: string;
    try {
      attemptId = await this.prisma.$transaction(async (tx) => {
        // The unique indexes refuse a second attempt with the same number, and a second attempt
        // in progress, when two starts arrive at the same moment.
        const row = await tx.quizAttempt.create({
          data: {
            schoolId: klass.schoolId,
            quizId: quiz.id,
            studentId: profileId,
            attemptNumber: attempts.length + 1,
            startedAt: now,
            deadlineAt: attemptDeadline(now, quiz.timeLimitSeconds, quiz.closesAt),
          },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: 'quiz.attempt.start',
            entityType: 'QuizAttempt',
            entityId: row.id,
            after: { quizId: quiz.id, attemptNumber: row.attemptNumber },
            context,
          },
          tx,
        );
        return row.id;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(ALREADY_STARTED);
      throw error;
    }
    return this.view(actor, classId, quizId, attemptId);
  }

  /** The student's own attempt. One whose time ran out is submitted first (S9-2). */
  async view(
    actor: AuthUser,
    classId: string,
    quizId: string,
    attemptId: string,
  ): Promise<AttemptView> {
    const { quiz, profileId } = await this.forStudent(actor, classId, quizId);
    await this.marking.finishOverdue({ id: attemptId, quizId: quiz.id, studentId: profileId });
    const attempt = await this.ownAttempt(quiz.id, profileId, attemptId);
    return toAttemptView(quiz, attempt);
  }

  /** Saves answers while the attempt is in progress (autosave). */
  async save(
    actor: AuthUser,
    classId: string,
    quizId: string,
    attemptId: string,
    answers: Record<string, QuizAnswer | null>,
  ): Promise<AttemptView> {
    const { quiz, profileId } = await this.forStudent(actor, classId, quizId);
    const attempt = await this.openAttempt(quiz, profileId, attemptId);
    const merged = mergeAnswers(quiz, answersOf(attempt), answers);
    const updated = await this.prisma.quizAttempt.updateMany({
      where: { id: attempt.id, status: 'IN_PROGRESS' },
      data: { answers: merged },
    });
    if (updated.count === 0) throw new ConflictException(ALREADY_SUBMITTED);
    return this.view(actor, classId, quizId, attempt.id);
  }

  /** QUIZ-03: the final answers are saved and the attempt is marked on the server. */
  async submit(
    actor: AuthUser,
    classId: string,
    quizId: string,
    attemptId: string,
    answers: Record<string, QuizAnswer | null>,
    context: RequestContext,
  ): Promise<AttemptView> {
    const { quiz, profileId } = await this.forStudent(actor, classId, quizId);
    const attempt = await this.openAttempt(quiz, profileId, attemptId);
    const finished = await this.marking.finish(attempt, {
      answers: mergeAnswers(quiz, answersOf(attempt), answers),
      submittedAt: new Date(),
      actorId: actor.id,
      context,
    });
    if (!finished) throw new ConflictException(ALREADY_SUBMITTED);
    return this.view(actor, classId, quizId, attempt.id);
  }

  // ── Teacher and school administrators ───────────────────────────────

  /** Every actively enrolled student, plus anyone with attempts who has since left the class. */
  async list(actor: AuthUser, classId: string, quizId: string): Promise<QuizAttemptsResponse> {
    const { klass } = await this.access.requireStaff(actor, classId);
    const quiz = await this.quizzes.find(klass.id, quizId);
    await this.marking.finishOverdue({ quizId: quiz.id });
    const [enrollments, attempts] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { classId: klass.id, status: 'ACTIVE' },
        include: STUDENT_INCLUDE,
      }),
      this.prisma.quizAttempt.findMany({
        where: { quizId: quiz.id },
        include: STUDENT_INCLUDE,
        orderBy: { attemptNumber: 'asc' },
      }),
    ]);
    const enrolled = new Set(enrollments.map((e) => e.student.id));
    const students = new Map(
      enrollments.map((e) => [
        e.student.id,
        { id: e.student.id, ...e.student.user, enrolled: true },
      ]),
    );
    for (const a of attempts) {
      if (!enrolled.has(a.studentId)) {
        students.set(a.studentId, { id: a.student.id, ...a.student.user, enrolled: false });
      }
    }
    const rows: QuizAttemptRow[] = [...students.values()].map((student) => {
      const mine = attempts.filter((a) => a.studentId === student.id);
      return {
        student,
        attempts: mine.map(toStaffAttemptSummary),
        bestScore: bestScore(mine.filter((a) => a.status === 'GRADED').map(scoreOfRow)),
      };
    });
    rows.sort((a, b) => a.student.name.localeCompare(b.student.name));
    return {
      quiz: {
        id: quiz.id,
        title: quiz.title,
        totalMarks: totalMarksOf(quiz.questions),
        maxAttempts: quiz.maxAttempts,
      },
      rows,
    };
  }

  async staffDetail(
    actor: AuthUser,
    classId: string,
    quizId: string,
    attemptId: string,
  ): Promise<StaffAttemptDetail> {
    const { klass } = await this.access.requireStaff(actor, classId);
    const quiz = await this.quizzes.find(klass.id, quizId);
    await this.marking.finishOverdue({ id: attemptId, quizId: quiz.id });
    return this.toStaffDetail(klass.id, quiz, attemptId);
  }

  /** S9-1: the class's teacher changes short-answer marks; the score and result follow. */
  async adjust(
    actor: AuthUser,
    classId: string,
    quizId: string,
    attemptId: string,
    changes: Record<string, number>,
    context: RequestContext,
  ): Promise<StaffAttemptDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'quiz.review');
    const quiz = await this.quizzes.find(klass.id, quizId);
    await this.marking.finishOverdue({ id: attemptId, quizId: quiz.id });
    const attempt = await this.prisma.quizAttempt.findFirst({
      where: { id: attemptId, quizId: quiz.id },
    });
    if (!attempt) throw new NotFoundException(ATTEMPT_NOT_FOUND);
    const current = marksOf(attempt);
    if (attempt.status !== 'GRADED' || !current) {
      throw new ConflictException('Marks can be changed once the attempt is submitted.');
    }
    const outcome = adjustMarks(quiz.questions.map(toMarkable), current, changes);
    if ('error' in outcome) throw new BadRequestException(outcome.error);

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Only if nobody changed the marks since they were read.
      const updated = await tx.quizAttempt.updateMany({
        where: { id: attempt.id, status: 'GRADED', gradedAt: attempt.gradedAt },
        data: { questionMarks: outcome.questionMarks, score: outcome.score, gradedAt: now },
      });
      if (updated.count === 0) throw new ConflictException(CHANGED_MEANWHILE);
      await tx.result.update({
        where: { quizAttemptId: attempt.id },
        data: { marks: outcome.score },
      });
      const changed = Object.keys(changes).filter(
        (id) => current[id]?.marks !== outcome.questionMarks[id]?.marks,
      );
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'quiz.attempt.mark',
          entityType: 'QuizAttempt',
          entityId: attempt.id,
          before: {
            score: scoreOfRow(attempt),
            marks: Object.fromEntries(changed.map((id) => [id, current[id]?.marks ?? 0])),
          },
          after: {
            score: outcome.score,
            marks: Object.fromEntries(changed.map((id) => [id, outcome.questionMarks[id]!.marks])),
          },
          context,
        },
        tx,
      );
    });
    return this.toStaffDetail(klass.id, quiz, attempt.id);
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  /** Only students of the class (with `quiz.attempt`) take quizzes; their own profile ID. */
  private async forStudent(actor: AuthUser, classId: string, quizId: string) {
    const { klass, viewerRole, quiz } = await this.quizzes.viewable(actor, classId, quizId);
    if (viewerRole !== 'student') {
      throw new ForbiddenException('Only students in the class can take quizzes.');
    }
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId_schoolId: { userId: actor.id, schoolId: klass.schoolId } },
    });
    if (!profile) throw new NotFoundException(ATTEMPT_NOT_FOUND);
    return { klass, quiz, profileId: profile.id };
  }

  private async ownAttempt(quizId: string, studentId: string, attemptId: string) {
    const attempt = await this.prisma.quizAttempt.findFirst({
      where: { id: attemptId, quizId, studentId },
    });
    if (!attempt) throw new NotFoundException(ATTEMPT_NOT_FOUND);
    return attempt;
  }

  /**
   * The student's attempt, still in progress and within its time (S9-2). If the time ran out,
   * the saved answers are submitted and the request is refused.
   */
  private async openAttempt(
    quiz: QuizRow,
    studentId: string,
    attemptId: string,
  ): Promise<AttemptWithQuiz> {
    const attempt = await this.marking.findAttempt({ id: attemptId, quizId: quiz.id, studentId });
    if (!attempt) throw new NotFoundException(ATTEMPT_NOT_FOUND);
    if (attempt.status !== 'IN_PROGRESS') throw new ConflictException(ALREADY_SUBMITTED);
    if (!acceptsAnswers(new Date(), this.marking.deadlineOf(attempt))) {
      await this.marking.finishOverdue({ id: attempt.id });
      throw new ConflictException(TIME_UP);
    }
    return attempt;
  }

  private async toStaffDetail(
    classId: string,
    quiz: QuizRow,
    attemptId: string,
  ): Promise<StaffAttemptDetail> {
    const attempt = await this.prisma.quizAttempt.findFirst({
      where: { id: attemptId, quizId: quiz.id },
      include: STUDENT_INCLUDE,
    });
    if (!attempt) throw new NotFoundException(ATTEMPT_NOT_FOUND);
    const enrolled =
      (await this.prisma.enrollment.count({
        where: { classId, studentId: attempt.studentId, status: 'ACTIVE' },
      })) > 0;
    const marks = marksOf(attempt);
    return {
      ...toStaffAttemptSummary(attempt),
      student: { id: attempt.student.id, ...attempt.student.user, enrolled },
      quiz: { id: quiz.id, title: quiz.title, totalMarks: totalMarksOf(quiz.questions) },
      deadlineAt:
        attemptDeadline(attempt.startedAt, quiz.timeLimitSeconds, quiz.closesAt)?.toISOString() ??
        null,
      questions: quiz.questions.map(toTeacherQuestion),
      answers: answersOf(attempt),
      results: marks && attempt.status === 'GRADED' ? questionResults(quiz.questions, marks) : null,
    };
  }
}

const STUDENT_INCLUDE = {
  student: { select: { id: true, user: { select: { name: true, email: true } } } },
} satisfies Prisma.EnrollmentInclude & Prisma.QuizAttemptInclude;

/**
 * Applies the new answers to the saved ones. Every answer must belong to a question of the quiz
 * and fit it (an option of that question, true/false, or text); null clears an answer.
 */
function mergeAnswers(
  quiz: QuizRow,
  saved: QuizAnswers,
  changes: Record<string, QuizAnswer | null>,
): QuizAnswers {
  const merged: QuizAnswers = { ...saved };
  for (const [questionId, answer] of Object.entries(changes)) {
    const question = quiz.questions.find((q) => q.id === questionId);
    if (!question) throw new BadRequestException('An answer is for a question not in this quiz.');
    if (answer === null) {
      delete merged[questionId];
      continue;
    }
    if (!fitsQuestion(toMarkable(question).key, answer)) {
      throw new BadRequestException('An answer does not fit its question. Reload the page.');
    }
    merged[questionId] = answer;
  }
  return merged;
}

/** The student's view: no correct answers; the review only after the quiz closes (S9-4). */
function toAttemptView(quiz: QuizRow, attempt: Prisma.QuizAttemptGetPayload<object>): AttemptView {
  const now = new Date();
  const graded = attempt.status === 'GRADED';
  const marks = marksOf(attempt);
  return {
    id: attempt.id,
    quizId: quiz.id,
    classId: quiz.classId,
    quizTitle: quiz.title,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    startedAt: attempt.startedAt.toISOString(),
    deadlineAt:
      attemptDeadline(attempt.startedAt, quiz.timeLimitSeconds, quiz.closesAt)?.toISOString() ??
      null,
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    serverNow: now.toISOString(),
    questions: quiz.questions.map(toStudentQuestion),
    answers: answersOf(attempt),
    totalMarks: totalMarksOf(quiz.questions),
    score: graded ? scoreOfRow(attempt) : null,
    review:
      graded && marks && canReview(now, quiz.closesAt)
        ? questionResults(quiz.questions, marks)
        : null,
  };
}
