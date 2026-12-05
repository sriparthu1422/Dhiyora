import type {
  AuthUser,
  ClassResultsResponse,
  ClassResultsRow,
  MyClassResults,
  MyResult,
  MyResultsResponse,
  ResultItem,
  SubmissionStudent,
} from '@dhiyora/types';
import { Injectable, NotFoundException } from '@nestjs/common';
import { csvDocument, percent, reportFileName } from '../admin/admin-rules.js';
import { csvLine } from '../attendance/attendance-rules.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { can, hasSchoolRole } from '../access/permissions.js';
import { ClassAccessService } from '../classes/class-access.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QuizMarkingService } from '../quizzes/quiz-marking.service.js';
import { sumMarks } from '../quizzes/quiz-rules.js';

export const RESULT_INCLUDE = {
  submission: {
    select: {
      status: true,
      returnedAt: true,
      assignment: { select: { id: true, title: true, dueAt: true } },
    },
  },
  quizAttempt: {
    select: { status: true, quiz: { select: { id: true, title: true, closesAt: true } } },
  },
} satisfies Prisma.ResultInclude;

export type ResultRow = Prisma.ResultGetPayload<{ include: typeof RESULT_INCLUDE }>;

/** What a result row counts towards, or null when it does not count (yet). */
export interface Counted {
  itemId: string;
  kind: 'assignment' | 'quiz';
  title: string;
  date: Date | null;
  marks: number;
  maxMarks: number;
  publishedAt: Date | null;
}

/**
 * Results (S9-6), read-only: returned assignment marks (S8-1) and quiz scores, where the best
 * attempt counts (S9-3). Attempts whose time ran out are submitted first (S9-2).
 */
@Injectable()
export class ResultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly marking: QuizMarkingService,
    private readonly audit: AuditService,
  ) {}

  /** The class's teacher (`result.view.class`) and school administrators. */
  async forClass(actor: AuthUser, classId: string): Promise<ClassResultsResponse> {
    const { klass, viewerRole } = await this.access.requireStaff(actor, classId);
    if (viewerRole === 'teach' && !can(actor, 'result.view.class', klass.schoolId)) {
      throw new NotFoundException('Class not found');
    }
    await this.marking.finishOverdue({ quiz: { classId: klass.id } });

    const [assignments, quizzes, enrollments, results] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { classId: klass.id, status: 'PUBLISHED' },
        select: { id: true, title: true, dueAt: true, maxMarks: true },
      }),
      this.prisma.quiz.findMany({
        where: { classId: klass.id, status: 'PUBLISHED' },
        select: { id: true, title: true, closesAt: true, questions: { select: { marks: true } } },
      }),
      this.prisma.enrollment.findMany({
        where: { classId: klass.id, status: 'ACTIVE' },
        include: STUDENT_INCLUDE,
      }),
      this.prisma.result.findMany({
        where: { classId: klass.id },
        include: { ...RESULT_INCLUDE, ...STUDENT_INCLUDE },
      }),
    ]);

    const items: ResultItem[] = sortItems([
      ...assignments.map((a) => ({
        id: a.id,
        kind: 'assignment' as const,
        title: a.title,
        maxMarks: a.maxMarks.toNumber(),
        date: a.dueAt?.toISOString() ?? null,
      })),
      ...quizzes.map((q) => ({
        id: q.id,
        kind: 'quiz' as const,
        title: q.title,
        maxMarks: sumMarks(q.questions.map((x) => x.marks.toNumber())),
        date: q.closesAt?.toISOString() ?? null,
      })),
    ]);

    const students = new Map<string, SubmissionStudent>(
      enrollments.map((e) => [
        e.student.id,
        { id: e.student.id, ...e.student.user, enrolled: true },
      ]),
    );
    const counted = results.flatMap((r) => {
      const c = countedOf(r);
      return c ? [{ ...c, studentId: r.studentId, student: r.student }] : [];
    });
    for (const c of counted) {
      if (!students.has(c.studentId)) {
        students.set(c.studentId, { id: c.student.id, ...c.student.user, enrolled: false });
      }
    }

    const rows: ClassResultsRow[] = [...students.values()].map((student) => {
      const marks: Record<string, number | null> = Object.fromEntries(
        items.map((i) => [i.id, null]),
      );
      for (const c of counted) {
        if (c.studentId !== student.id || !(c.itemId in marks)) continue;
        const current = marks[c.itemId];
        marks[c.itemId] =
          current === null || current === undefined ? c.marks : Math.max(current, c.marks);
      }
      return { student, marks };
    });
    rows.sort((a, b) => a.student.name.localeCompare(b.student.name));
    return { class: { id: klass.id, name: klass.name }, items, rows };
  }

  /**
   * S11-4 (export deferred from S9-6): the class's results as CSV, one row per student, one column
   * per item, then the student's average. Exports are audited.
   */
  async exportClassCsv(
    actor: AuthUser,
    classId: string,
    context: RequestContext,
  ): Promise<{ fileName: string; csv: string }> {
    const { class: klass, items, rows } = await this.forClass(actor, classId);
    const lines = [
      csvLine([
        'Student',
        'Email',
        ...items.map(
          (i) => `${i.title} (${i.kind === 'quiz' ? 'quiz' : 'assignment'}, out of ${i.maxMarks})`,
        ),
        'Average %',
      ]),
      ...rows.map((row) => {
        let marks = 0;
        let max = 0;
        for (const item of items) {
          const m = row.marks[item.id];
          if (m === null || m === undefined) continue;
          marks += m;
          max += item.maxMarks;
        }
        const average = percent(marks, max);
        return csvLine([
          row.student.name,
          row.student.email,
          ...items.map((i) => {
            const m = row.marks[i.id];
            return m === null || m === undefined ? '' : String(m);
          }),
          average === null ? '' : String(average),
        ]);
      }),
    ];
    const school = await this.prisma.class.findUniqueOrThrow({
      where: { id: klass.id },
      select: { schoolId: true },
    });
    await this.audit.record({
      actorId: actor.id,
      schoolId: school.schoolId,
      action: 'results.export',
      entityType: 'Class',
      entityId: klass.id,
      after: { students: rows.length, items: items.length },
      context,
    });
    return { fileName: reportFileName('results', klass.name), csv: csvDocument(lines) };
  }

  /** The student's own results in the classes they are actively enrolled in. */
  async mine(actor: AuthUser): Promise<MyResultsResponse> {
    if (actor.status !== 'ACTIVE') return { classes: [] };
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        status: 'ACTIVE',
        student: { userId: actor.id },
        class: { school: { status: 'ACTIVE' } },
      },
      include: { class: { select: { id: true, name: true, schoolId: true } } },
      orderBy: { class: { name: 'asc' } },
    });
    const allowed = enrollments.filter(
      (e) =>
        can(actor, 'result.view.own', e.class.schoolId) &&
        hasSchoolRole(actor, 'STUDENT', e.class.schoolId),
    );
    if (allowed.length === 0) return { classes: [] };
    await this.marking.finishOverdue({ student: { userId: actor.id } });
    const results = await this.prisma.result.findMany({
      where: {
        classId: { in: allowed.map((e) => e.class.id) },
        student: { userId: actor.id },
      },
      include: RESULT_INCLUDE,
    });

    const classes: MyClassResults[] = allowed.map((e) => {
      const best = new Map<string, MyResult>();
      for (const r of results) {
        if (r.classId !== e.class.id) continue;
        const c = countedOf(r);
        if (!c) continue;
        const current = best.get(c.itemId);
        if (current && current.marks >= c.marks) continue;
        best.set(c.itemId, {
          id: c.itemId,
          kind: c.kind,
          title: c.title,
          maxMarks: c.maxMarks,
          date: c.date?.toISOString() ?? null,
          marks: c.marks,
          publishedAt: c.publishedAt?.toISOString() ?? null,
        });
      }
      return {
        class: { id: e.class.id, name: e.class.name },
        results: sortItems([...best.values()]),
      };
    });
    return { classes };
  }
}

const STUDENT_INCLUDE = {
  student: { select: { id: true, user: { select: { name: true, email: true } } } },
} satisfies Prisma.EnrollmentInclude & Prisma.ResultInclude;

/** Only returned assignment work (S8-1) and finished quiz attempts count. */
export function countedOf(r: ResultRow): Counted | null {
  const base = {
    marks: r.marks.toNumber(),
    maxMarks: r.maxMarks.toNumber(),
    publishedAt: r.publishedAt,
  };
  if (r.submission) {
    if (r.submission.status !== 'RETURNED') return null;
    const a = r.submission.assignment;
    return { ...base, itemId: a.id, kind: 'assignment', title: a.title, date: a.dueAt };
  }
  if (r.quizAttempt) {
    if (r.quizAttempt.status !== 'GRADED') return null;
    const q = r.quizAttempt.quiz;
    return { ...base, itemId: q.id, kind: 'quiz', title: q.title, date: q.closesAt };
  }
  return null;
}

/** By date (none last), then by title. */
function sortItems<T extends { date: string | null; title: string }>(items: T[]): T[] {
  return items.sort((a, b) => {
    if (a.date !== b.date) {
      if (a.date === null) return 1;
      if (b.date === null) return -1;
      return a.date.localeCompare(b.date);
    }
    return a.title.localeCompare(b.title);
  });
}
