import type {
  AttendanceReportResponse,
  AttendanceReportStudentRow,
  AttendanceStatus,
  AuthUser,
  ReportClass,
  ResultsReportClassRow,
  ResultsReportResponse,
  ResultsReportStudentRow,
  SchoolOverviewResponse,
} from '@dhiyora/types';
import { addDays, todayIn } from '@dhiyora/validation';
import { Injectable } from '@nestjs/common';
import { can } from '../access/permissions.js';
import { csvLine, toDbDate } from '../attendance/attendance-rules.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QuizMarkingService } from '../quizzes/quiz-marking.service.js';
import { countedOf, RESULT_INCLUDE } from '../results/results.service.js';
import {
  addCount,
  csvDocument,
  meanPercent,
  percent,
  periodIn,
  reportFileName,
  totalsOf,
} from './admin-rules.js';
import { AuditLogService } from './audit-log.service.js';

type Tally = Partial<Record<AttendanceStatus, number>>;

const CLASS_SELECT = {
  id: true,
  name: true,
  archivedAt: true,
  teacher: { select: { user: { select: { name: true } } } },
} satisfies Prisma.ClassSelect;

type ClassRow = Prisma.ClassGetPayload<{ select: typeof CLASS_SELECT }>;

const LOWEST_COUNT = 10;
const RECENT_ACTIVITY = 5;

/**
 * Admin overview (S11-7) and school reports (S11-4). The guard checks `report.view` in the school;
 * every query is limited to that school.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auditLog: AuditLogService,
    private readonly marking: QuizMarkingService,
  ) {}

  async overview(actor: AuthUser, schoolId: string): Promise<SchoolOverviewResponse> {
    const school = await this.prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { id: true, name: true, timezone: true },
    });
    const to = todayIn(school.timezone);
    const from = addDays(to, -29);
    const now = new Date();
    const [teachers, students, classes, joinRequests, accessRequests, attendance] =
      await Promise.all([
        this.prisma.userRole.count({ where: { schoolId, role: { name: 'TEACHER' } } }),
        this.prisma.userRole.count({ where: { schoolId, role: { name: 'STUDENT' } } }),
        this.prisma.class.count({ where: { schoolId, archivedAt: null } }),
        this.prisma.enrollment.count({
          where: {
            schoolId,
            status: 'PENDING',
            class: { archivedAt: null },
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        }),
        this.prisma.accessRequest.count({ where: { schoolId, status: 'PENDING' } }),
        this.prisma.attendance.groupBy({
          by: ['status'],
          where: { schoolId, date: { gte: toDbDate(from), lte: toDbDate(to) } },
          _count: { _all: true },
        }),
      ]);
    const tally: Tally = {};
    for (const row of attendance) addCount(tally, row.status, row._count._all);
    return {
      school,
      counts: { teachers, students, classes },
      pending: { joinRequests, accessRequests },
      attendance: { from, to, totals: totalsOf(tally) },
      recentActivity: can(actor, 'audit.view', schoolId)
        ? await this.auditLog.latest(schoolId, RECENT_ACTIVITY)
        : null,
    };
  }

  // ── Attendance ───────────────────────────────────────────────────────

  async attendance(schoolId: string, from: string, to: string): Promise<AttendanceReportResponse> {
    const { timezone, classes, perStudent, daysMarked, students } = await this.attendanceData(
      schoolId,
      from,
      to,
    );
    const schoolTally: Tally = {};
    const classTallies = new Map<string, Tally>();
    const classStudents = new Map<string, Set<string>>();
    for (const [key, tally] of perStudent) {
      const [classId, studentId] = key.split(':') as [string, string];
      const classTally = classTallies.get(classId) ?? {};
      for (const [status, count] of Object.entries(tally) as [AttendanceStatus, number][]) {
        addCount(classTally, status, count);
        addCount(schoolTally, status, count);
      }
      classTallies.set(classId, classTally);
      classStudents.set(classId, (classStudents.get(classId) ?? new Set()).add(studentId));
    }

    const lowest: AttendanceReportStudentRow[] = [...perStudent.entries()]
      .map(([key, tally]) => {
        const [classId, studentId] = key.split(':') as [string, string];
        return { classId, studentId, totals: totalsOf(tally) };
      })
      .filter((r) => r.totals.rate !== null && classes.has(r.classId) && students.has(r.studentId))
      .sort((a, b) => a.totals.rate! - b.totals.rate! || b.totals.counted - a.totals.counted)
      .slice(0, LOWEST_COUNT)
      .map((r) => {
        const klass = classes.get(r.classId)!;
        return {
          student: students.get(r.studentId)!,
          class: { id: klass.id, name: klass.name },
          totals: r.totals,
        };
      });

    return {
      from,
      to,
      timezone,
      totals: totalsOf(schoolTally),
      classes: [...classes.values()]
        .filter((c) => c.archivedAt === null || classTallies.has(c.id))
        .map((c) => ({
          class: toReportClass(c),
          students: classStudents.get(c.id)?.size ?? 0,
          daysMarked: daysMarked.get(c.id) ?? 0,
          totals: totalsOf(classTallies.get(c.id) ?? {}),
        }))
        .sort((a, b) => a.class.name.localeCompare(b.class.name)),
      lowest,
    };
  }

  async exportAttendance(
    actor: AuthUser,
    schoolId: string,
    from: string,
    to: string,
    context: RequestContext,
  ): Promise<{ fileName: string; csv: string }> {
    const { classes, perStudent, students, schoolName } = await this.attendanceData(
      schoolId,
      from,
      to,
    );
    const rows = [...perStudent.entries()]
      .map(([key, tally]) => {
        const [classId, studentId] = key.split(':') as [string, string];
        return { klass: classes.get(classId), student: students.get(studentId), tally };
      })
      .filter((r) => r.klass && r.student)
      .sort(
        (a, b) =>
          a.klass!.name.localeCompare(b.klass!.name) ||
          a.student!.name.localeCompare(b.student!.name),
      );
    const lines = [
      csvLine([
        'Class',
        'Teacher',
        'Student',
        'Email',
        'Present',
        'Late',
        'Absent',
        'Excused',
        'Attendance %',
      ]),
      ...rows.map(({ klass, student, tally }) => {
        const t = totalsOf(tally);
        return csvLine([
          klass!.name,
          klass!.teacher.user.name,
          student!.name,
          student!.email,
          String(t.present),
          String(t.late),
          String(t.absent),
          String(t.excused),
          t.rate === null ? '' : String(t.rate),
        ]);
      }),
    ];
    await this.audit.record({
      actorId: actor.id,
      schoolId,
      action: 'attendance.report.export',
      entityType: 'School',
      entityId: schoolId,
      after: { from, to, rows: rows.length },
      context,
    });
    return {
      fileName: reportFileName('attendance', schoolName, from, to),
      csv: csvDocument(lines),
    };
  }

  // ── Results ──────────────────────────────────────────────────────────

  /**
   * S11-4: results whose score became visible to the student in the period (returned work, S8-1;
   * finished quiz attempts, best attempt per quiz, S9-3), per class and per student.
   */
  async results(schoolId: string, from: string, to: string): Promise<ResultsReportResponse> {
    const school = await this.prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { timezone: true },
    });
    await this.marking.finishOverdue({ quiz: { schoolId } });
    const [classes, results] = await Promise.all([
      this.prisma.class.findMany({ where: { schoolId }, select: CLASS_SELECT }),
      this.prisma.result.findMany({
        where: { schoolId, publishedAt: periodIn(from, to, school.timezone) },
        include: {
          ...RESULT_INCLUDE,
          student: { select: { id: true, user: { select: { name: true, email: true } } } },
        },
      }),
    ]);

    // Best marks per class, student and item.
    const best = new Map<
      string,
      { classId: string; studentId: string; itemId: string; marks: number; max: number }
    >();
    const people = new Map<string, { id: string; name: string; email: string }>();
    for (const r of results) {
      const c = countedOf(r);
      if (!c) continue;
      people.set(r.studentId, { id: r.studentId, ...r.student.user });
      const key = `${r.classId}:${r.studentId}:${c.itemId}`;
      const current = best.get(key);
      if (!current || c.marks > current.marks) {
        best.set(key, {
          classId: r.classId,
          studentId: r.studentId,
          itemId: c.itemId,
          marks: c.marks,
          max: c.maxMarks,
        });
      }
    }

    type StudentScore = { items: number; marks: number; max: number };
    const byClass = new Map<string, Map<string, StudentScore>>();
    const itemsByClass = new Map<string, Set<string>>();
    for (const b of best.values()) {
      const studentsOf = byClass.get(b.classId) ?? new Map<string, StudentScore>();
      const s = studentsOf.get(b.studentId) ?? { items: 0, marks: 0, max: 0 };
      s.items += 1;
      s.marks += b.marks;
      s.max += b.max;
      studentsOf.set(b.studentId, s);
      byClass.set(b.classId, studentsOf);
      itemsByClass.set(b.classId, (itemsByClass.get(b.classId) ?? new Set()).add(b.itemId));
    }

    const rows: ResultsReportClassRow[] = classes
      .filter((c) => c.archivedAt === null || byClass.has(c.id))
      .map((c) => {
        const studentRows: ResultsReportStudentRow[] = [
          ...(byClass.get(c.id) ?? new Map<string, StudentScore>()),
        ]
          .map(([studentId, s]) => ({
            student: people.get(studentId)!,
            items: s.items,
            marks: round2(s.marks),
            maxMarks: round2(s.max),
            average: percent(s.marks, s.max),
          }))
          .sort((a, b) => a.student.name.localeCompare(b.student.name));
        return {
          class: toReportClass(c),
          gradedItems: itemsByClass.get(c.id)?.size ?? 0,
          average: meanPercent(studentRows.map((s) => s.average)),
          students: studentRows,
        };
      })
      .sort((a, b) => a.class.name.localeCompare(b.class.name));
    return { from, to, timezone: school.timezone, classes: rows };
  }

  async exportResults(
    actor: AuthUser,
    schoolId: string,
    from: string,
    to: string,
    context: RequestContext,
  ): Promise<{ fileName: string; csv: string }> {
    const report = await this.results(schoolId, from, to);
    const school = await this.prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { name: true },
    });
    const lines = [
      csvLine([
        'Class',
        'Teacher',
        'Student',
        'Email',
        'Graded items',
        'Marks',
        'Out of',
        'Average %',
      ]),
    ];
    let count = 0;
    for (const c of report.classes) {
      for (const s of c.students) {
        count += 1;
        lines.push(
          csvLine([
            c.class.name,
            c.class.teacherName,
            s.student.name,
            s.student.email,
            String(s.items),
            String(s.marks),
            String(s.maxMarks),
            s.average === null ? '' : String(s.average),
          ]),
        );
      }
    }
    await this.audit.record({
      actorId: actor.id,
      schoolId,
      action: 'results.report.export',
      entityType: 'School',
      entityId: schoolId,
      after: { from, to, rows: count },
      context,
    });
    return {
      fileName: reportFileName('results', school.name, from, to),
      csv: csvDocument(lines),
    };
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  /** Counts per class, student and status in the period; classes and students by id. */
  private async attendanceData(schoolId: string, from: string, to: string) {
    const school = await this.prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { name: true, timezone: true },
    });
    const date = { gte: toDbDate(from), lte: toDbDate(to) };
    const [classRows, counts, days] = await Promise.all([
      this.prisma.class.findMany({ where: { schoolId }, select: CLASS_SELECT }),
      this.prisma.attendance.groupBy({
        by: ['classId', 'studentId', 'status'],
        where: { schoolId, date },
        _count: { _all: true },
      }),
      this.prisma.attendance.groupBy({ by: ['classId', 'date'], where: { schoolId, date } }),
    ]);
    const perStudent = new Map<string, Tally>();
    for (const row of counts) {
      const key = `${row.classId}:${row.studentId}`;
      const tally = perStudent.get(key) ?? {};
      addCount(tally, row.status, row._count._all);
      perStudent.set(key, tally);
    }
    const daysMarked = new Map<string, number>();
    for (const d of days) daysMarked.set(d.classId, (daysMarked.get(d.classId) ?? 0) + 1);
    const studentIds = [...new Set(counts.map((c) => c.studentId))];
    const profiles = await this.prisma.studentProfile.findMany({
      where: { schoolId, id: { in: studentIds } },
      select: { id: true, user: { select: { name: true, email: true } } },
    });
    return {
      schoolName: school.name,
      timezone: school.timezone,
      classes: new Map(classRows.map((c) => [c.id, c])),
      perStudent,
      daysMarked,
      students: new Map(profiles.map((p) => [p.id, { id: p.id, ...p.user }])),
    };
  }
}

function toReportClass(c: ClassRow): ReportClass {
  return {
    id: c.id,
    name: c.name,
    archived: c.archivedAt !== null,
    teacherName: c.teacher.user.name,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
