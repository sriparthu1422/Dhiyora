'use client';

import type {
  AttendanceSheetResponse,
  AttendanceStatus,
  AttendanceTotals,
  MyClassAttendance,
} from '@dhiyora/types';
import { addDays, ATTENDANCE_NOTE_MAX_LENGTH, ATTENDANCE_STATUSES } from '@dhiyora/validation';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@dhiyora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheckIcon, DownloadIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  attendanceExportUrl,
  attendanceKeys,
  fetchAttendanceSheet,
  fetchAttendanceSummary,
  fetchMyAttendance,
  saveAttendance,
} from '@/lib/api/attendance';
import { classKeys, fetchTeachingClasses } from '@/lib/api/classes';
import { ATTENDANCE_LABEL, attendedText, dayText, rateText } from '@/lib/attendance';
import { ActionError } from '../classes/shared';
import { dateTime } from '../assignments/shared';

const STATUS_VARIANT = {
  PRESENT: 'success',
  LATE: 'warning',
  ABSENT: 'error',
  EXCUSED: 'info',
} as const satisfies Record<AttendanceStatus, string>;

export function AttendanceBadge({ status }: { status: AttendanceStatus }) {
  return (
    <Badge variant={STATUS_VARIANT[status]} data-testid="attendance-status">
      {ATTENDANCE_LABEL[status]}
    </Badge>
  );
}

function TotalsLine({ totals }: { totals: AttendanceTotals }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <span>Present {totals.present}</span>
      <span>Late {totals.late}</span>
      <span>Absent {totals.absent}</span>
      <span>Excused {totals.excused}</span>
    </span>
  );
}

// ── Teacher ────────────────────────────────────────────────────────────

/** Teacher dashboard → Attendance: one class at a time. */
export function TeacherAttendancePage() {
  const classes = useQuery({ queryKey: classKeys.teaching, queryFn: fetchTeachingClasses });
  const [chosen, setChosen] = useState<string | null>(null);
  const classId = chosen ?? classes.data?.[0]?.id ?? null;
  return (
    <>
      <PageHeader
        title="Attendance"
        description="Take attendance for a day, see each student’s rate and download records."
      />
      {classes.isPending ? (
        <LoadingState label="Loading your classes…" />
      ) : classes.isError ? (
        <ErrorState onRetry={() => void classes.refetch()} />
      ) : classes.data.length === 0 || !classId ? (
        <EmptyState
          icon={<CalendarCheckIcon aria-hidden />}
          title="No classes yet"
          description="Create a class to take attendance."
          action={
            <Button asChild variant="outline">
              <Link href="/teacher/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <>
          <Field className="max-w-sm">
            <FieldLabel htmlFor="attendance-class">Class</FieldLabel>
            <Select value={classId} onValueChange={setChosen}>
              <SelectTrigger id="attendance-class" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {classes.data.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                    {c.archived ? ' (archived)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <ClassAttendance key={classId} classId={classId} canExport />
        </>
      )}
    </>
  );
}

/**
 * Marking sheet for a day (S10-1, S10-2) and a summary with CSV export (S10-4, S10-5). Used on the
 * Attendance page and in the class's Attendance tab.
 */
export function ClassAttendance({ classId, canExport }: { classId: string; canExport: boolean }) {
  // null = today in the school's time zone (the server decides).
  const [date, setDate] = useState<string | null>(null);
  const sheet = useQuery({
    queryKey: attendanceKeys.sheet(classId, date),
    queryFn: () => fetchAttendanceSheet(classId, date),
  });
  if (sheet.isPending) return <LoadingState label="Loading attendance…" />;
  if (sheet.isError) return <ErrorState onRetry={() => void sheet.refetch()} />;
  const data = sheet.data;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Take attendance</h2>
          </CardTitle>
          <CardDescription>
            Everyone starts as present: mark only who was absent, late or excused, then save. Dates
            follow the school’s time zone ({data.timezone}).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field className="max-w-xs">
            <FieldLabel htmlFor="attendance-date">Date</FieldLabel>
            <Input
              id="attendance-date"
              type="date"
              value={data.date}
              max={data.today}
              onChange={(e) => {
                const value = e.target.value;
                if (value && value <= data.today) setDate(value === data.today ? null : value);
              }}
            />
            <FieldDescription>{dayText(data.date)}</FieldDescription>
          </Field>
          {/* A new sheet (other day, or saved by someone) starts the form again from the server. */}
          <AttendanceSheet
            key={`${data.date}|${data.updatedAt ?? ''}`}
            classId={classId}
            sheet={data}
          />
        </CardContent>
      </Card>
      <AttendanceSummaryCard classId={classId} today={data.today} canExport={canExport} />
    </div>
  );
}

type Draft = Record<string, { status: AttendanceStatus; note: string }>;

function AttendanceSheet({ classId, sheet }: { classId: string; sheet: AttendanceSheetResponse }) {
  const queryClient = useQueryClient();
  const current = sheet.rows.filter((r) => r.student.enrolled);
  const [draft, setDraft] = useState<Draft>(() =>
    Object.fromEntries(
      current.map((r) => [r.student.id, { status: r.status ?? 'PRESENT', note: r.note ?? '' }]),
    ),
  );
  const save = useMutation({
    mutationFn: () =>
      saveAttendance(classId, sheet.date, {
        records: current.map((r) => ({
          studentId: r.student.id,
          status: draft[r.student.id]!.status,
          note: draft[r.student.id]!.note.trim() || null,
        })),
      }),
    onSuccess: (saved) => {
      toast.success('Attendance saved');
      queryClient.setQueryData(
        attendanceKeys.sheet(classId, saved.date === saved.today ? null : saved.date),
        saved,
      );
      void queryClient.invalidateQueries({ queryKey: attendanceKeys.all });
    },
  });
  const editable = sheet.canMark;
  const change = (studentId: string, value: Partial<Draft[string]>) =>
    setDraft((d) => ({ ...d, [studentId]: { ...d[studentId]!, ...value } }));

  if (sheet.rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No students in this class yet.</p>;
  }
  const counts = ATTENDANCE_STATUSES.map(
    (s) => [s, current.filter((r) => draft[r.student.id]?.status === s).length] as const,
  );
  return (
    <div className="space-y-4" data-testid="attendance-sheet">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {sheet.marked ? (
          <Badge variant="success" data-testid="attendance-marked">
            Taken
          </Badge>
        ) : (
          <Badge variant="secondary" data-testid="attendance-marked">
            Not taken yet
          </Badge>
        )}
        {sheet.updatedAt && (
          <span className="text-muted-foreground">Last saved {dateTime(sheet.updatedAt)}</span>
        )}
        {!editable && (
          <span className="text-muted-foreground">
            {sheet.class.archived
              ? 'This class is archived, so attendance can’t be changed.'
              : 'View only.'}
          </span>
        )}
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {sheet.rows.map((row) => {
          const own = draft[row.student.id];
          const name = row.student.name;
          return (
            <li
              key={row.student.id}
              className="flex flex-col gap-3 p-3 md:flex-row md:items-center"
              data-testid="attendance-row"
            >
              <div className="min-w-40 md:w-48">
                <div className="font-medium text-foreground">{name}</div>
                {!row.student.enrolled && (
                  <Badge variant="secondary" className="mt-1">
                    Left the class
                  </Badge>
                )}
              </div>
              {own && editable ? (
                <>
                  <fieldset className="flex flex-wrap gap-2">
                    <legend className="sr-only">Attendance for {name}</legend>
                    {ATTENDANCE_STATUSES.map((status) => (
                      <label
                        key={status}
                        className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm text-foreground has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:outline-2"
                      >
                        <input
                          type="radio"
                          name={`attendance-${row.student.id}`}
                          className="size-4 accent-primary"
                          checked={own.status === status}
                          onChange={() => change(row.student.id, { status })}
                        />
                        {ATTENDANCE_LABEL[status]}
                      </label>
                    ))}
                  </fieldset>
                  <Input
                    aria-label={`Note for ${name}`}
                    placeholder="Note (optional)"
                    className="md:max-w-xs"
                    maxLength={ATTENDANCE_NOTE_MAX_LENGTH}
                    value={own.note}
                    onChange={(e) => change(row.student.id, { note: e.target.value })}
                  />
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {row.status ? (
                    <AttendanceBadge status={row.status} />
                  ) : (
                    <span className="text-muted-foreground">Not marked</span>
                  )}
                  {row.note && <span className="text-muted-foreground">{row.note}</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editable && current.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save attendance'}
          </Button>
          <span className="text-sm text-muted-foreground" data-testid="attendance-counts">
            {counts.map(([s, n]) => `${ATTENDANCE_LABEL[s]} ${n}`).join(' · ')}
          </span>
        </div>
      )}
      <ActionError error={save.error} />
    </div>
  );
}

function AttendanceSummaryCard({
  classId,
  today,
  canExport,
}: {
  classId: string;
  today: string;
  canExport: boolean;
}) {
  const [from, setFrom] = useState(() => addDays(today, -29));
  const [to, setTo] = useState(today);
  const valid = from <= to && to <= today;
  const summary = useQuery({
    queryKey: attendanceKeys.summary(classId, from, to),
    queryFn: () => fetchAttendanceSummary(classId, from, to),
    enabled: valid,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Summary</h2>
        </CardTitle>
        <CardDescription>
          The rate counts present and late as attended; excused days are left out.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-44">
            <FieldLabel htmlFor="attendance-from">From</FieldLabel>
            <Input
              id="attendance-from"
              type="date"
              value={from}
              max={to}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
            />
          </Field>
          <Field className="w-44">
            <FieldLabel htmlFor="attendance-to">To</FieldLabel>
            <Input
              id="attendance-to"
              type="date"
              value={to}
              min={from}
              max={today}
              onChange={(e) => e.target.value && setTo(e.target.value)}
            />
          </Field>
          {canExport && valid && (
            <Button asChild variant="outline">
              <a href={attendanceExportUrl(classId, from, to)} download>
                <DownloadIcon aria-hidden /> Download CSV
              </a>
            </Button>
          )}
        </div>
        {!valid ? (
          <p className="text-sm text-destructive">Choose a start date on or before the end date.</p>
        ) : summary.isPending ? (
          <LoadingState label="Loading the summary…" />
        ) : summary.isError ? (
          <ErrorState onRetry={() => void summary.refetch()} />
        ) : summary.data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No students in this class yet.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground" data-testid="days-marked">
              Attendance taken on {summary.data.daysMarked} day
              {summary.data.daysMarked === 1 ? '' : 's'} in this period.
            </p>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Days</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.data.rows.map((row) => (
                    <TableRow key={row.student.id} data-testid="summary-row">
                      <TableCell>
                        <div className="font-medium text-foreground">{row.student.name}</div>
                        {!row.student.enrolled && (
                          <Badge variant="secondary" className="mt-1">
                            Left the class
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <TotalsLine totals={row.totals} />
                      </TableCell>
                      <TableCell className="text-right font-medium" data-testid="summary-rate">
                        {rateText(row.totals)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ── Student ────────────────────────────────────────────────────────────

/** Student dashboard → Attendance: your own records and rate per class (ATT-02). */
export function StudentAttendancePage() {
  const mine = useQuery({ queryKey: attendanceKeys.mine, queryFn: fetchMyAttendance });
  return (
    <>
      <PageHeader title="Attendance" description="Your attendance in each of your classes." />
      {mine.isPending ? (
        <LoadingState label="Loading your attendance…" />
      ) : mine.isError ? (
        <ErrorState onRetry={() => void mine.refetch()} />
      ) : mine.data.classes.every((c) => c.records.length === 0) ? (
        <EmptyState
          icon={<CalendarCheckIcon aria-hidden />}
          title="No attendance yet"
          description="Your attendance appears here once your teachers take it."
          action={
            <Button asChild variant="outline">
              <Link href="/student/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {mine.data.classes
            .filter((c) => c.records.length > 0)
            .map((c) => (
              <MyClassAttendanceCard key={c.class.id} item={c} />
            ))}
        </div>
      )}
    </>
  );
}

function MyClassAttendanceCard({ item }: { item: MyClassAttendance }) {
  return (
    <Card data-testid="class-attendance">
      <CardHeader>
        <CardTitle>
          <h2>{item.class.name}</h2>
        </CardTitle>
        <CardDescription className="space-y-1">
          <span className="block text-2xl font-semibold text-foreground" data-testid="my-rate">
            {rateText(item.totals)}
          </span>
          <span className="block">{attendedText(item.totals)}</span>
          <TotalsLine totals={item.totals} />
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Note</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {item.records.map((r) => (
              <TableRow key={r.date} data-testid="my-attendance-record">
                <TableCell>{dayText(r.date)}</TableCell>
                <TableCell>
                  <AttendanceBadge status={r.status} />
                </TableCell>
                <TableCell className="text-muted-foreground">{r.note ?? ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
