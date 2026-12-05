import type { QuizAnswers } from '@dhiyora/types';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { DomainEvents } from '../events/domain-events.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { attemptDeadline, isOverdue, markAttempt } from './quiz-rules.js';
import { answersOf, toMarkable, totalMarksOf } from './quiz-views.js';

const ATTEMPT_WITH_QUIZ = {
  quiz: {
    select: {
      id: true,
      classId: true,
      timeLimitSeconds: true,
      closesAt: true,
      questions: { orderBy: { position: 'asc' } },
    },
  },
  student: { select: { userId: true } },
} satisfies Prisma.QuizAttemptInclude;

export type AttemptWithQuiz = Prisma.QuizAttemptGetPayload<{ include: typeof ATTEMPT_WITH_QUIZ }>;

export interface FinishOptions {
  answers: QuizAnswers;
  submittedAt: Date;
  /** Null for the automatic submit when time ran out (S9-2). */
  actorId: string | null;
  context?: RequestContext;
}

/**
 * Ends attempts and marks them on the server (QUIZ-03, S9-1). Used when a student submits and,
 * S9-2, when an attempt's time ran out without a submit: the saved answers are then submitted the
 * next time anyone reads the attempt, so no background job is needed.
 */
@Injectable()
export class QuizMarkingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  /** The attempt with what marking needs, or null. */
  findAttempt(where: Prisma.QuizAttemptWhereInput): Promise<AttemptWithQuiz | null> {
    return this.prisma.quizAttempt.findFirst({ where, include: ATTEMPT_WITH_QUIZ });
  }

  /**
   * Marks the attempt, records the result and the audit entry. Returns false when the attempt was
   * no longer in progress (another request finished it first).
   */
  async finish(attempt: AttemptWithQuiz, options: FinishOptions): Promise<boolean> {
    const { questions } = attempt.quiz;
    const { questionMarks, score } = markAttempt(questions.map(toMarkable), options.answers);
    const totalMarks = totalMarksOf(questions);
    const now = new Date();
    const finished = await this.prisma.$transaction(async (tx) => {
      // Only if still in progress: a student's submit and the automatic submit cannot both count.
      const updated = await tx.quizAttempt.updateMany({
        where: { id: attempt.id, status: 'IN_PROGRESS' },
        data: {
          status: 'GRADED',
          answers: options.answers,
          questionMarks,
          score,
          submittedAt: options.submittedAt,
          gradedAt: now,
        },
      });
      if (updated.count === 0) return false;
      // S9-3: every finished attempt has a result; the best one counts.
      await tx.result.create({
        data: {
          schoolId: attempt.schoolId,
          classId: attempt.quiz.classId,
          studentId: attempt.studentId,
          source: 'QUIZ',
          quizAttemptId: attempt.id,
          marks: score,
          maxMarks: totalMarks,
          publishedAt: now,
        },
      });
      await this.audit.record(
        {
          actorId: options.actorId,
          schoolId: attempt.schoolId,
          action: options.actorId ? 'quiz.attempt.submit' : 'quiz.attempt.autosubmit',
          entityType: 'QuizAttempt',
          entityId: attempt.id,
          after: {
            quizId: attempt.quizId,
            attemptNumber: attempt.attemptNumber,
            score,
            totalMarks,
            answered: Object.keys(options.answers).length,
          },
          context: options.context,
        },
        tx,
      );
      return true;
    });
    if (finished) {
      // AI-readiness decision 2: other modules (and later analytics) can react to completions.
      this.events.publish('QuizCompleted', {
        attemptId: attempt.id,
        quizId: attempt.quizId,
        classId: attempt.quiz.classId,
        schoolId: attempt.schoolId,
        studentId: attempt.studentId,
        score,
        automatic: options.actorId === null,
      });
    }
    return finished;
  }

  /** S9-2: submits the saved answers of every matching attempt whose time has run out. */
  async finishOverdue(where: Prisma.QuizAttemptWhereInput): Promise<void> {
    const open = await this.prisma.quizAttempt.findMany({
      where: { ...where, status: 'IN_PROGRESS' },
      include: ATTEMPT_WITH_QUIZ,
    });
    const now = new Date();
    for (const attempt of open) {
      const deadline = this.deadlineOf(attempt);
      if (!isOverdue(now, deadline)) continue;
      await this.finish(attempt, {
        answers: answersOf(attempt),
        submittedAt: deadline!,
        actorId: null,
      });
    }
  }

  deadlineOf(attempt: AttemptWithQuiz): Date | null {
    return attemptDeadline(attempt.startedAt, attempt.quiz.timeLimitSeconds, attempt.quiz.closesAt);
  }
}
