import type {
  AttendanceSheetResponse,
  AttendanceStatus,
  AttendanceSummaryResponse,
  AuthUser,
  MyAttendanceResponse,
  SaveAttendanceRequest,
  SubmissionStudent,
} from '@dhiyora/types';
import { summariseAttendance, todayIn } from '@dhiyora/validation';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { can, hasSchoolRole } from '../access/permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { ClassAccessService, type ClassWithRelations } from '../classes/class-access.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { csvLine, exportFileName, fromDbDate, isAfter, toDbDate } from './attendance-rules.js';

const STUDENT_SELECT = {
  id: true,
  user: { select: { name: true, email: true } },
} satisfies Prisma.StudentProfileSelect;

type StudentRow = Prisma.StudentProfileGetPayload<{ select: typeof STUDENT_SELECT }>;

const FUTURE_DATE = 'Attendance can’t be taken for a future date.';

/**
 * Attendance (Phase 1.10). S10-1: the class's own teacher marks and changes any day up to today in
 * the school's time zone (S10-3); school administrators view; archived classes are read-only;
 * every change is audited. Students see only their own records (ATT-02).
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly audit: AuditService,
  ) {}

  /** The marking sheet for one day: the class's teacher and school administrators. */
  async sheet(
    actor: AuthUser,
    classId: string,
    date: string | undefined,
  ): Promise<AttendanceSheetResponse> {
    const { klass, viewerRole } = await this.staff(actor, classId);
    const timezone = await this.timezoneOf(klass.schoolId);
    const today = todayIn(timezone);
    const day = date ?? today;
    if (isAfter(day, today)) throw new BadRequestException(FUTURE_DATE);

    const [enrollments, records] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { classId: klass.id, status: 'ACTIVE' },
        select: { student: { select: STUDENT_SELECT } },
      }),
      this.prisma.attendance.findMany({
        where: { classId: klass.id, date: toDbDate(day) },
        include: { student: { select: STUDENT_SELECT } },
      }),
    ]);
    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    const students = rosterOf(
      enrollments.map((e) => e.student),
      records.map((r) => r.student),
    );
    const updatedAt = records.reduce<Date | null>(
      (latest, r) => (latest && latest > r.updatedAt ? latest : r.updatedAt),
      null,
    );
    return {
      class: { id: klass.id, name: klass.name, archived: klass.archivedAt !== null },
      date: day,
      today,
      timezone,
      marked: records.length > 0,
      updatedAt: updatedAt?.toISOString() ?? null,
      canMark:
        viewerRole === 'teach' &&
        klass.archivedAt === null &&
        can(actor, 'attendance.mark', klass.schoolId),
      rows: students.map((student) => {
        const record = byStudent.get(student.id);
        return { student, status: record?.status ?? null, note: record?.note ?? null };
      }),
    };
  }

  /** ATT-01, S10-2: saves the day's attendance for the class's current students. */
  async save(
    actor: AuthUser,
    classId: string,
    date: string,
    input: SaveAttendanceRequest,
    context: RequestContext,
  ): Promise<AttendanceSheetResponse> {
    const klass = await this.access.requireTeacher(actor, classId, 'attendance.mark');
    const today = todayIn(await this.timezoneOf(klass.schoolId));
    if (isAfter(date, today)) throw new BadRequestException(FUTURE_DATE);

    const ids = input.records.map((r) => r.studentId);
    const enrolled = await this.prisma.enrollment.findMany({
      where: { classId: klass.id, status: 'ACTIVE', studentId: { in: ids } },
      select: { studentId: true },
    });
    if (enrolled.length !== new Set(ids).size) {
      throw new BadRequestException('Some of these students are not in this class.');
    }

    const day = toDbDate(date);
    const existing = await this.prisma.attendance.findMany({
      where: { classId: klass.id, date: day, studentId: { in: ids } },
    });
    const before = new Map(existing.map((r) => [r.studentId, r]));
    const changed = input.records.filter((r) => {
      const old = before.get(r.studentId);
      return !old || old.status !== r.status || (old.note ?? null) !== (r.note ?? null);
    });

    if (changed.length > 0) {
      const anyBefore = await this.prisma.attendance.count({
        where: { classId: klass.id, date: day },
      });
      await this.prisma.$transaction(async (tx) => {
        for (const r of changed) {
          await tx.attendance.upsert({
            where: {
              classId_studentId_date: { classId: klass.id, studentId: r.studentId, date: day },
            },
            create: {
              schoolId: klass.schoolId,
              classId: klass.id,
              studentId: r.studentId,
              date: day,
              status: r.status,
              note: r.note ?? null,
              markedById: actor.id,
            },
            update: { status: r.status, note: r.note ?? null, markedById: actor.id },
          });
        }
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: anyBefore === 0 ? 'attendance.mark' : 'attendance.update',
            entityType: 'Class',
            entityId: klass.id,
            before: {
              date,
              records: Object.fromEntries(
                changed
                  .filter((r) => before.has(r.studentId))
                  .map((r) => {
                    const old = before.get(r.studentId)!;
                    return [r.studentId, { status: old.status, note: old.note }];
                  }),
              ),
            },
            after: {
              date,
              records: Object.fromEntries(
                changed.map((r) => [r.studentId, { status: r.status, note: r.note ?? null }]),
              ),
            },
            context,
          },
          tx,
        );
      });
    }
    return this.sheet(actor, klass.id, date);
  }

  /** Totals per student over a period (up to one year). */
  async summary(
    actor: AuthUser,
    classId: string,
    from: string,
    to: string,
  ): Promise<AttendanceSummaryResponse> {
    const { klass } = await this.staff(actor, classId);
    const { students, records } = await this.periodOf(klass, from, to);
    const byStudent = groupStatuses(records);
    return {
      class: { id: klass.id, name: klass.name },
      from,
      to,
      daysMarked: new Set(records.map((r) => r.date.getTime())).size,
      rows: students.map((student) => ({
        student,
        totals: summariseAttendance(byStudent.get(student.id) ?? []),
      })),
    };
  }

  /** S10-5: CSV for the class's teacher, one row per student per marked day. */
  async exportCsv(
    actor: AuthUser,
    classId: string,
    from: string,
    to: string,
    context: RequestContext,
  ): Promise<{ fileName: string; csv: string }> {
    const klass = await this.access.requireTeacher(actor, classId, 'attendance.export', {
      allowArchived: true,
    });
    const { records } = await this.periodOf(klass, from, to);
    const sorted = [...records].sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() ||
        a.student.user.name.localeCompare(b.student.user.name),
    );
    const lines = [
      csvLine(['Date', 'Student', 'Email', 'Status', 'Note']),
      ...sorted.map((r) =>
        csvLine([
          fromDbDate(r.date),
          r.student.user.name,
          r.student.user.email,
          STATUS_TEXT[r.status],
          r.note ?? '',
        ]),
      ),
    ];
    await this.audit.record({
      actorId: actor.id,
      schoolId: klass.schoolId,
      action: 'attendance.export',
      entityType: 'Class',
      entityId: klass.id,
      after: { from, to, rows: sorted.length },
      context,
    });
    // A byte-order mark so spreadsheet programs read names in any script correctly.
    return {
      fileName: exportFileName(klass.name, from, to),
      csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    };
  }

  /** ATT-02: the student's own attendance in the classes they are enrolled in. */
  async mine(actor: AuthUser): Promise<MyAttendanceResponse> {
    if (actor.status !== 'ACTIVE') return { classes: [] };
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        status: 'ACTIVE',
        student: { userId: actor.id },
        class: { school: { status: 'ACTIVE' } },
      },
      select: {
        studentId: true,
        class: { select: { id: true, name: true, schoolId: true } },
      },
      orderBy: { class: { name: 'asc' } },
    });
    const allowed = enrollments.filter(
      (e) =>
        can(actor, 'attendance.view.own', e.class.schoolId) &&
        hasSchoolRole(actor, 'STUDENT', e.class.schoolId),
    );
    if (allowed.length === 0) return { classes: [] };
    const records = await this.prisma.attendance.findMany({
      where: {
        OR: allowed.map((e) => ({ classId: e.class.id, studentId: e.studentId })),
      },
      orderBy: { date: 'desc' },
    });
    return {
      classes: allowed.map((e) => {
        const own = records.filter((r) => r.classId === e.class.id && r.studentId === e.studentId);
        return {
          class: { id: e.class.id, name: e.class.name },
          totals: summariseAttendance(own.map((r) => r.status)),
          records: own.map((r) => ({ date: fromDbDate(r.date), status: r.status, note: r.note })),
        };
      }),
    };
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  /** The class's teacher or a school administrator; a teacher also needs `attendance.mark`. */
  private async staff(actor: AuthUser, classId: string) {
    const access = await this.access.requireStaff(actor, classId);
    if (access.viewerRole === 'teach' && !can(actor, 'attendance.mark', access.klass.schoolId)) {
      throw new NotFoundException('Class not found');
    }
    return access;
  }

  private async timezoneOf(schoolId: string): Promise<string> {
    const school = await this.prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { timezone: true },
    });
    return school.timezone;
  }

  /** Current students plus anyone with a record in the period, and the records. */
  private async periodOf(klass: ClassWithRelations, from: string, to: string) {
    const [enrollments, records] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { classId: klass.id, status: 'ACTIVE' },
        select: { student: { select: STUDENT_SELECT } },
      }),
      this.prisma.attendance.findMany({
        where: { classId: klass.id, date: { gte: toDbDate(from), lte: toDbDate(to) } },
        include: { student: { select: STUDENT_SELECT } },
      }),
    ]);
    return {
      students: rosterOf(
        enrollments.map((e) => e.student),
        records.map((r) => r.student),
      ),
      records,
    };
  }
}

const STATUS_TEXT: Record<AttendanceStatus, string> = {
  PRESENT: 'Present',
  ABSENT: 'Absent',
  LATE: 'Late',
  EXCUSED: 'Excused',
};

/** Current students, then students who have left but have records; by name. */
function rosterOf(current: StudentRow[], withRecords: StudentRow[]): SubmissionStudent[] {
  const roster = new Map<string, SubmissionStudent>();
  for (const s of current) roster.set(s.id, { id: s.id, ...s.user, enrolled: true });
  for (const s of withRecords) {
    if (!roster.has(s.id)) roster.set(s.id, { id: s.id, ...s.user, enrolled: false });
  }
  return [...roster.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function groupStatuses(records: { studentId: string; status: AttendanceStatus }[]) {
  const map = new Map<string, AttendanceStatus[]>();
  for (const r of records) map.set(r.studentId, [...(map.get(r.studentId) ?? []), r.status]);
  return map;
}
