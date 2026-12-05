import type {
  AuthUser,
  ClassQuizzesResponse,
  CreateQuizRequest,
  MyQuizProgress,
  QuestionInput,
  QuizCounts,
  QuizDetail,
  StudentQuiz,
  TeacherQuiz,
  UpdateQuizRequest,
} from '@dhiyora/types';
import { QUIZ_MAX_QUESTIONS } from '@dhiyora/validation';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { can, hasSchoolRole } from '../access/permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { DomainEvents } from '../events/domain-events.js';
import { ClassAccessService, type ClassWithRelations } from '../classes/class-access.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QuizMarkingService } from './quiz-marking.service.js';
import { bestScore, startRefusal } from './quiz-rules.js';
import {
  QUIZ_INCLUDE,
  QUIZ_ORDER,
  questionData,
  type QuizRow,
  scoreOfRow,
  toMyAttemptSummary,
  toQuizSummary,
  toTeacherQuestion,
} from './quiz-views.js';

export const QUIZ_NOT_FOUND = 'Quiz not found';
const QUESTION_NOT_FOUND = 'Question not found';
const PAST_CLOSING = 'Choose a closing time in the future.';
const OPENS_AFTER_CLOSES = 'The quiz must open before it closes.';
const DRAFT_ONLY_QUESTIONS =
  'Questions can only be changed while the quiz is a draft. Move it back to draft first.';

type AttemptRow = Prisma.QuizAttemptGetPayload<object>;

/**
 * Quizzes (Phase 1.9): the teacher's quiz and question editor, and the lists for every viewer.
 * Attempts are in QuizAttemptsService. Access is decided per class by ClassAccessService: the
 * class's teacher manages; school administrators view; enrolled students see published quizzes.
 */
@Injectable()
export class QuizzesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly marking: QuizMarkingService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  // ── Viewing ──────────────────────────────────────────────────────────

  /**
   * The quiz for any viewer of the class. Students need `quiz.attempt` and see only published
   * quizzes; anything else is "not found".
   */
  async viewable(actor: AuthUser, classId: string, quizId: string) {
    const { klass, viewerRole } = await this.access.requireViewer(actor, classId);
    const quiz = await this.find(klass.id, quizId);
    if (
      viewerRole === 'student' &&
      (quiz.status !== 'PUBLISHED' || !can(actor, 'quiz.attempt', klass.schoolId))
    ) {
      throw new NotFoundException(QUIZ_NOT_FOUND);
    }
    return { klass, viewerRole, quiz };
  }

  async detail(actor: AuthUser, classId: string, quizId: string): Promise<QuizDetail> {
    const { viewerRole, quiz } = await this.viewable(actor, classId, quizId);
    const base = {
      ...toQuizSummary(quiz),
      class: { id: quiz.class.id, name: quiz.class.name, archived: quiz.class.archivedAt !== null },
      viewerRole,
    };
    if (viewerRole !== 'student') {
      await this.marking.finishOverdue({ quizId: quiz.id });
      const counts = await this.counts([quiz]);
      return {
        ...base,
        questions: quiz.questions.map(toTeacherQuestion),
        counts: counts.get(quiz.id)!,
        mine: null,
      };
    }
    const mine = await this.progressFor(actor, [quiz]);
    return { ...base, questions: null, counts: null, mine: mine.get(quiz.id)! };
  }

  async listForClass(actor: AuthUser, classId: string): Promise<ClassQuizzesResponse> {
    const { klass, viewerRole } = await this.access.requireViewer(actor, classId);
    if (viewerRole === 'student') {
      if (!can(actor, 'quiz.attempt', klass.schoolId)) {
        throw new NotFoundException('Class not found');
      }
      const rows = await this.prisma.quiz.findMany({
        where: { classId: klass.id, status: 'PUBLISHED' },
        include: QUIZ_INCLUDE,
        orderBy: QUIZ_ORDER,
      });
      return { viewerRole, quizzes: await this.forStudent(actor, rows) };
    }
    await this.marking.finishOverdue({ quiz: { classId: klass.id } });
    const rows = await this.prisma.quiz.findMany({
      where: { classId: klass.id },
      include: QUIZ_INCLUDE,
      orderBy: QUIZ_ORDER,
    });
    return { viewerRole, quizzes: await this.forStaff(rows) };
  }

  /** Quizzes in every class the user teaches (the teacher's Quizzes page). */
  async listTeaching(actor: AuthUser): Promise<TeacherQuiz[]> {
    if (actor.status !== 'ACTIVE') return [];
    const where = {
      school: { status: 'ACTIVE' },
      class: { teacher: { userId: actor.id } },
    } as const;
    await this.marking.finishOverdue({ quiz: where });
    const rows = await this.prisma.quiz.findMany({
      where,
      include: QUIZ_INCLUDE,
      orderBy: QUIZ_ORDER,
    });
    return this.forStaff(rows.filter((row) => can(actor, 'quiz.manage', row.schoolId)));
  }

  /** Published quizzes in every class the student is actively enrolled in. */
  async listEnrolled(actor: AuthUser): Promise<StudentQuiz[]> {
    if (actor.status !== 'ACTIVE') return [];
    const rows = await this.prisma.quiz.findMany({
      where: {
        status: 'PUBLISHED',
        school: { status: 'ACTIVE' },
        class: { enrollments: { some: { status: 'ACTIVE', student: { userId: actor.id } } } },
      },
      include: QUIZ_INCLUDE,
      orderBy: QUIZ_ORDER,
    });
    return this.forStudent(
      actor,
      rows.filter(
        (row) =>
          can(actor, 'quiz.attempt', row.schoolId) && hasSchoolRole(actor, 'STUDENT', row.schoolId),
      ),
    );
  }

  // ── Teacher: create, edit, publish, delete ───────────────────────────

  /** QUIZ-01: always saved as a draft; the teacher adds questions and publishes when ready. */
  async create(
    actor: AuthUser,
    classId: string,
    input: CreateQuizRequest,
    context: RequestContext,
  ): Promise<QuizDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'quiz.manage');
    const subjectId = checkSubject(klass, input.subjectId);
    const closesAt = toDate(input.closesAt);
    if (closesAt && closesAt.getTime() <= Date.now()) throw new BadRequestException(PAST_CLOSING);

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.quiz.create({
        data: {
          schoolId: klass.schoolId,
          classId: klass.id,
          createdById: klass.teacherId,
          subjectId,
          title: input.title,
          description: input.description ?? '',
          timeLimitSeconds: toSeconds(input.timeLimitMinutes),
          opensAt: toDate(input.opensAt),
          closesAt,
          maxAttempts: input.maxAttempts ?? 1,
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'quiz.create',
          entityType: 'Quiz',
          entityId: row.id,
          after: { classId: klass.id, ...snapshot(row) },
          context,
        },
        tx,
      );
      return row;
    });
    return this.detail(actor, klass.id, created.id);
  }

  /**
   * Drafts can change anything. S9-5: once published, only the title, description and closing
   * time (to a time in the future) can change.
   */
  async update(
    actor: AuthUser,
    classId: string,
    quizId: string,
    input: UpdateQuizRequest,
    context: RequestContext,
  ): Promise<QuizDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'quiz.manage');
    const current = await this.find(klass.id, quizId);
    const before = snapshot(current);

    const data: Prisma.QuizUpdateInput = {
      title: input.title,
      description: input.description,
      subject:
        input.subjectId === undefined
          ? undefined
          : input.subjectId
            ? { connect: { id: checkSubject(klass, input.subjectId)! } }
            : { disconnect: true },
      timeLimitSeconds:
        input.timeLimitMinutes === undefined ? undefined : toSeconds(input.timeLimitMinutes),
      opensAt: input.opensAt === undefined ? undefined : toDate(input.opensAt),
      closesAt: input.closesAt === undefined ? undefined : toDate(input.closesAt),
      maxAttempts: input.maxAttempts,
    };

    if (current.status === 'PUBLISHED') {
      const locked: string[] = [];
      if (data.subject !== undefined && (input.subjectId ?? null) !== current.subjectId) {
        locked.push('subject');
      }
      if (
        data.timeLimitSeconds !== undefined &&
        data.timeLimitSeconds !== current.timeLimitSeconds
      ) {
        locked.push('time limit');
      }
      if (input.opensAt !== undefined && !sameTime(toDate(input.opensAt), current.opensAt)) {
        locked.push('opening time');
      }
      if (input.maxAttempts !== undefined && input.maxAttempts !== current.maxAttempts) {
        locked.push('number of attempts');
      }
      if (locked.length > 0) {
        throw new ConflictException(
          `This quiz is published, so its ${locked.join(', ')} can no longer change. ` +
            'Only the title, description and closing time can.',
        );
      }
      if (input.closesAt === null) {
        throw new BadRequestException('A published quiz needs a closing time.');
      }
    }

    const closesAt = input.closesAt === undefined ? current.closesAt : toDate(input.closesAt);
    const opensAt = input.opensAt === undefined ? current.opensAt : toDate(input.opensAt);
    if (closesAt && !sameTime(closesAt, current.closesAt) && closesAt.getTime() <= Date.now()) {
      throw new BadRequestException(PAST_CLOSING);
    }
    if (opensAt && closesAt && opensAt.getTime() >= closesAt.getTime()) {
      throw new BadRequestException(OPENS_AFTER_CLOSES);
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.quiz.update({ where: { id: current.id }, data });
      const after = snapshot(updated);
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
        (key) => after[key] !== before[key],
      );
      if (changed.length > 0) {
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: 'quiz.update',
            entityType: 'Quiz',
            entityId: current.id,
            before: pick(before, changed),
            after: pick(after, changed),
            context,
          },
          tx,
        );
      }
    });
    return this.detail(actor, klass.id, current.id);
  }

  /** Students in the class see it from now on. It needs questions and a future closing time. */
  async publish(
    actor: AuthUser,
    classId: string,
    quizId: string,
    context: RequestContext,
  ): Promise<QuizDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'quiz.manage');
    const current = await this.find(klass.id, quizId);
    if (current.status === 'PUBLISHED') return this.detail(actor, klass.id, current.id);
    if (current.questions.length === 0) {
      throw new ConflictException('Add at least one question before publishing.');
    }
    if (!current.closesAt) {
      throw new ConflictException('Set a closing time before publishing.');
    }
    if (current.closesAt.getTime() <= Date.now()) {
      throw new ConflictException('The closing time has passed. Change it before publishing.');
    }
    await this.setStatus(actor, klass, current.id, 'PUBLISHED', context);
    return this.detail(actor, klass.id, current.id);
  }

  /** S9-5: back to draft only while nobody has started it. */
  async unpublish(
    actor: AuthUser,
    classId: string,
    quizId: string,
    context: RequestContext,
  ): Promise<QuizDetail> {
    const klass = await this.access.requireTeacher(actor, classId, 'quiz.manage');
    const current = await this.find(klass.id, quizId);
    if (current.status === 'DRAFT') return this.detail(actor, klass.id, current.id);
    const started = await this.prisma.quizAttempt.count({ where: { quizId: current.id } });
    if (started > 0) {
      throw new ConflictException(
        'Students have already started this quiz, so it stays published.',
      );
    }
    await this.setStatus(actor, klass, current.id, 'DRAFT', context);
    return this.detail(actor, klass.id, current.id);
  }

  /** S9-5: only drafts are deleted (nobody has started them); their questions go too. */
  async remove(
    actor: AuthUser,
    classId: string,
    quizId: string,
    context: RequestContext,
  ): Promise<void> {
    const klass = await this.access.requireTeacher(actor, classId, 'quiz.manage');
    const current = await this.find(klass.id, quizId);
    if (current.status !== 'DRAFT') {
      throw new ConflictException('Only drafts can be deleted. Move the quiz back to draft first.');
    }
    await this.prisma.$transaction(async (tx) => {
      // A draft has no attempts (it is never shown to students); questions are deleted with it.
      await tx.quiz.delete({ where: { id: current.id } });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'quiz.delete',
          entityType: 'Quiz',
          entityId: current.id,
          before: { classId: klass.id, ...snapshot(current), questions: current.questions.length },
          context,
        },
        tx,
      );
    });
  }

  // ── Teacher: questions (drafts only, S9-5) ───────────────────────────

  async addQuestion(
    actor: AuthUser,
    classId: string,
    quizId: string,
    input: QuestionInput,
    context: RequestContext,
  ): Promise<QuizDetail> {
    const { klass, quiz } = await this.editableDraft(actor, classId, quizId);
    if (quiz.questions.length >= QUIZ_MAX_QUESTIONS) {
      throw new ConflictException(`A quiz can have at most ${QUIZ_MAX_QUESTIONS} questions.`);
    }
    const position = (quiz.questions.at(-1)?.position ?? 0) + 1;
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.question.create({
        data: {
          quizId: quiz.id,
          type: input.type,
          prompt: input.prompt,
          marks: input.marks,
          position,
          ...questionData(input),
        },
      });
      await this.recordQuestion(tx, actor, klass, 'quiz.question.add', row.id, quiz.id, context, {
        after: { type: input.type, marks: input.marks },
      });
    });
    return this.detail(actor, klass.id, quiz.id);
  }

  async updateQuestion(
    actor: AuthUser,
    classId: string,
    quizId: string,
    questionId: string,
    input: QuestionInput,
    context: RequestContext,
  ): Promise<QuizDetail> {
    const { klass, quiz } = await this.editableDraft(actor, classId, quizId);
    const current = quiz.questions.find((q) => q.id === questionId);
    if (!current) throw new NotFoundException(QUESTION_NOT_FOUND);
    await this.prisma.$transaction(async (tx) => {
      await tx.question.update({
        where: { id: current.id },
        data: {
          type: input.type,
          prompt: input.prompt,
          marks: input.marks,
          ...questionData(input),
        },
      });
      await this.recordQuestion(
        tx,
        actor,
        klass,
        'quiz.question.update',
        current.id,
        quiz.id,
        context,
        {
          before: { type: current.type, marks: current.marks.toNumber() },
          after: { type: input.type, marks: input.marks },
        },
      );
    });
    return this.detail(actor, klass.id, quiz.id);
  }

  async removeQuestion(
    actor: AuthUser,
    classId: string,
    quizId: string,
    questionId: string,
    context: RequestContext,
  ): Promise<QuizDetail> {
    const { klass, quiz } = await this.editableDraft(actor, classId, quizId);
    const current = quiz.questions.find((q) => q.id === questionId);
    if (!current) throw new NotFoundException(QUESTION_NOT_FOUND);
    await this.prisma.$transaction(async (tx) => {
      await tx.question.delete({ where: { id: current.id } });
      await this.recordQuestion(
        tx,
        actor,
        klass,
        'quiz.question.remove',
        current.id,
        quiz.id,
        context,
        { before: { type: current.type, prompt: current.prompt.slice(0, 200) } },
      );
    });
    return this.detail(actor, klass.id, quiz.id);
  }

  /** Swaps the question with the one before or after it. */
  async moveQuestion(
    actor: AuthUser,
    classId: string,
    quizId: string,
    questionId: string,
    direction: 'up' | 'down',
  ): Promise<QuizDetail> {
    const { klass, quiz } = await this.editableDraft(actor, classId, quizId);
    const index = quiz.questions.findIndex((q) => q.id === questionId);
    if (index < 0) throw new NotFoundException(QUESTION_NOT_FOUND);
    const other = quiz.questions[direction === 'up' ? index - 1 : index + 1];
    if (other) {
      const current = quiz.questions[index]!;
      await this.prisma.$transaction([
        this.prisma.question.update({
          where: { id: current.id },
          data: { position: other.position },
        }),
        this.prisma.question.update({
          where: { id: other.id },
          data: { position: current.position },
        }),
      ]);
    }
    return this.detail(actor, klass.id, quiz.id);
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  async find(classId: string, quizId: string): Promise<QuizRow> {
    const row = await this.prisma.quiz.findFirst({
      where: { id: quizId, classId },
      include: QUIZ_INCLUDE,
    });
    if (!row) throw new NotFoundException(QUIZ_NOT_FOUND);
    return row;
  }

  /**
   * The student's attempts and what they may do next, per quiz. Attempts whose time ran out are
   * submitted first (S9-2), so the result is current.
   */
  async progressFor(actor: AuthUser, quizzes: QuizRow[]): Promise<Map<string, MyQuizProgress>> {
    const result = new Map<string, MyQuizProgress>();
    if (quizzes.length === 0) return result;
    const where = { quizId: { in: quizzes.map((q) => q.id) }, student: { userId: actor.id } };
    await this.marking.finishOverdue(where);
    const attempts = await this.prisma.quizAttempt.findMany({
      where,
      orderBy: { attemptNumber: 'asc' },
    });
    const now = new Date();
    for (const quiz of quizzes) {
      const mine = attempts.filter((a) => a.quizId === quiz.id);
      result.set(quiz.id, progress(quiz, mine, now));
    }
    return result;
  }

  private async editableDraft(actor: AuthUser, classId: string, quizId: string) {
    const klass = await this.access.requireTeacher(actor, classId, 'quiz.manage');
    const quiz = await this.find(klass.id, quizId);
    if (quiz.status !== 'DRAFT') throw new ConflictException(DRAFT_ONLY_QUESTIONS);
    return { klass, quiz };
  }

  private recordQuestion(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    klass: ClassWithRelations,
    action: string,
    questionId: string,
    quizId: string,
    context: RequestContext,
    change: { before?: Prisma.InputJsonObject; after?: Prisma.InputJsonObject },
  ) {
    return this.audit.record(
      {
        actorId: actor.id,
        schoolId: klass.schoolId,
        action,
        entityType: 'Question',
        entityId: questionId,
        before: change.before ? { quizId, ...change.before } : undefined,
        after: change.after ? { quizId, ...change.after } : undefined,
        context,
      },
      tx,
    );
  }

  private async setStatus(
    actor: AuthUser,
    klass: ClassWithRelations,
    quizId: string,
    status: 'DRAFT' | 'PUBLISHED',
    context: RequestContext,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.quiz.update({
        where: { id: quizId },
        data: { status, publishedAt: status === 'PUBLISHED' ? new Date() : null },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: status === 'PUBLISHED' ? 'quiz.publish' : 'quiz.unpublish',
          entityType: 'Quiz',
          entityId: quizId,
          context,
        },
        tx,
      );
    });
    if (status === 'PUBLISHED') {
      this.events.publish('QuizPublished', { quizId, classId: klass.id, schoolId: klass.schoolId });
    }
  }

  /** Attempt counts per quiz, and active students per class. */
  private async counts(rows: QuizRow[]): Promise<Map<string, QuizCounts>> {
    const result = new Map<string, QuizCounts>();
    if (rows.length === 0) return result;
    const classIds = [...new Set(rows.map((r) => r.classId))];
    const quizIds = rows.map((r) => r.id);
    const [students, inProgress, completed] = await Promise.all([
      this.prisma.enrollment.groupBy({
        by: ['classId'],
        where: { classId: { in: classIds }, status: 'ACTIVE' },
        _count: { _all: true },
      }),
      this.prisma.quizAttempt.groupBy({
        by: ['quizId'],
        where: { quizId: { in: quizIds }, status: 'IN_PROGRESS' },
        _count: { _all: true },
      }),
      this.prisma.quizAttempt.groupBy({
        by: ['quizId', 'studentId'],
        where: { quizId: { in: quizIds }, status: 'GRADED' },
      }),
    ]);
    const studentsByClass = new Map(students.map((s) => [s.classId, s._count._all]));
    const inProgressByQuiz = new Map(inProgress.map((g) => [g.quizId, g._count._all]));
    for (const row of rows) {
      result.set(row.id, {
        students: studentsByClass.get(row.classId) ?? 0,
        completed: completed.filter((g) => g.quizId === row.id).length,
        inProgress: inProgressByQuiz.get(row.id) ?? 0,
      });
    }
    return result;
  }

  private async forStaff(rows: QuizRow[]): Promise<TeacherQuiz[]> {
    const counts = await this.counts(rows);
    const now = new Date();
    return rows.map((row) => ({
      ...toQuizSummary(row, now),
      class: { id: row.class.id, name: row.class.name },
      counts: counts.get(row.id)!,
    }));
  }

  private async forStudent(actor: AuthUser, rows: QuizRow[]): Promise<StudentQuiz[]> {
    const mine = await this.progressFor(actor, rows);
    const now = new Date();
    return rows.map((row) => ({
      ...toQuizSummary(row, now),
      class: { id: row.class.id, name: row.class.name },
      mine: mine.get(row.id)!,
    }));
  }
}

/** The student's standing in one quiz. */
function progress(quiz: QuizRow, attempts: AttemptRow[], now: Date): MyQuizProgress {
  const inProgress = attempts.find((a) => a.status === 'IN_PROGRESS') ?? null;
  const attemptsLeft = Math.max(0, quiz.maxAttempts - attempts.length);
  const refusal = startRefusal({
    now,
    opensAt: quiz.opensAt,
    closesAt: quiz.closesAt,
    maxAttempts: quiz.maxAttempts,
    attemptsUsed: attempts.length,
    inProgress: inProgress !== null,
  });
  return {
    attempts: attempts.map(toMyAttemptSummary),
    inProgressId: inProgress?.id ?? null,
    attemptsLeft,
    bestScore: bestScore(attempts.filter((a) => a.status === 'GRADED').map(scoreOfRow)),
    canStart: refusal === null && quiz.class.archivedAt === null,
  };
}

/** A subject must belong to the same class. */
function checkSubject(
  klass: ClassWithRelations,
  subjectId: string | null | undefined,
): string | null {
  if (!subjectId) return null;
  if (!klass.subjects.some((s) => s.id === subjectId)) {
    throw new BadRequestException('Choose one of this class’s subjects');
  }
  return subjectId;
}

const toDate = (value: string | null | undefined): Date | null => (value ? new Date(value) : null);

const toSeconds = (minutes: number | null | undefined): number | null =>
  minutes === null || minutes === undefined ? null : minutes * 60;

const sameTime = (a: Date | null, b: Date | null) =>
  (a?.getTime() ?? null) === (b?.getTime() ?? null);

function snapshot(row: Prisma.QuizGetPayload<object>) {
  return {
    title: row.title,
    description: row.description,
    subjectId: row.subjectId,
    timeLimitSeconds: row.timeLimitSeconds,
    opensAt: row.opensAt?.toISOString() ?? null,
    closesAt: row.closesAt?.toISOString() ?? null,
    maxAttempts: row.maxAttempts,
    status: row.status,
  };
}

function pick<T extends object>(value: T, keys: (keyof T)[]): Prisma.InputJsonValue {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Prisma.InputJsonValue;
}
