'use client';

import type { AuditEntry, SchoolSettings } from '@dhiyora/types';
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
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Label,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@dhiyora/ui';
import {
  ATTENDANCE_MAX_RANGE_DAYS,
  AUDIT_ACTION_GROUPS,
  addDays,
  daysInRange,
  schoolSettingsFormSchema,
  todayIn,
} from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, FileTextIcon, ScrollTextIcon } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { dateTime } from '@/components/assignments/shared';
import { ActionError } from '@/components/classes/shared';
import { useCurrentUser } from '@/hooks/use-current-user';
import { actionText, auditValueText } from '@/lib/admin';
import {
  adminKeys,
  type AuditFilter,
  fetchAttendanceReport,
  fetchAuditLog,
  fetchOverview,
  fetchResultsReport,
  fetchSchoolSettings,
  reportExportUrl,
  updateSchoolSettings,
} from '@/lib/api/admin';
import { attendedText, rateText } from '@/lib/attendance';
import { adminSchoolsKey, SchoolPicker, useAdminSchool } from './school-picker';

function NoSchool() {
  return (
    <EmptyState
      icon={<FileTextIcon aria-hidden />}
      title="No school to manage yet"
      description="Create a school on the Schools page first."
    />
  );
}

function percentText(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}

// ── Reports (S11-4) ────────────────────────────────────────────────────

/** Admin dashboard → Reports: attendance and results for a period, with CSV downloads. */
export function AdminReportsPage() {
  const { schools, list, school, choose } = useAdminSchool();
  // The school's time zone decides what "today" is (S10-3).
  const overview = useQuery({
    queryKey: adminKeys.overview(school?.id ?? ''),
    queryFn: () => fetchOverview(school!.id),
    enabled: Boolean(school),
  });
  return (
    <>
      <PageHeader
        title="Reports"
        description="Attendance and results across the school’s classes, for up to one year."
      />
      <SchoolPicker list={list} school={school} choose={choose} />
      {schools.isPending || (school && overview.isPending) ? (
        <LoadingState label="Loading…" />
      ) : schools.isError || overview.isError ? (
        <ErrorState
          onRetry={() => {
            void schools.refetch();
            void overview.refetch();
          }}
        />
      ) : !school || !overview.data ? (
        <NoSchool />
      ) : (
        <SchoolReports
          key={school.id}
          schoolId={school.id}
          today={todayIn(overview.data.school.timezone)}
        />
      )}
    </>
  );
}

function SchoolReports({ schoolId, today }: { schoolId: string; today: string }) {
  const [from, setFrom] = useState(() => addDays(today, -29));
  const [to, setTo] = useState(today);
  const error =
    from > to
      ? 'Choose a start date on or before the end date.'
      : daysInRange(from, to) > ATTENDANCE_MAX_RANGE_DAYS
        ? `Choose a period of at most ${ATTENDANCE_MAX_RANGE_DAYS} days.`
        : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-44">
          <FieldLabel htmlFor="report-from">From</FieldLabel>
          <Input
            id="report-from"
            type="date"
            value={from}
            max={to}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
          />
        </Field>
        <Field className="w-44">
          <FieldLabel htmlFor="report-to">To</FieldLabel>
          <Input
            id="report-to"
            type="date"
            value={to}
            min={from}
            max={today}
            onChange={(e) => e.target.value && setTo(e.target.value)}
          />
        </Field>
      </div>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : (
        <Tabs defaultValue="attendance">
          <TabsList>
            <TabsTrigger value="attendance">Attendance</TabsTrigger>
            <TabsTrigger value="results">Results</TabsTrigger>
          </TabsList>
          <TabsContent value="attendance">
            <AttendanceReport schoolId={schoolId} from={from} to={to} />
          </TabsContent>
          <TabsContent value="results">
            <ResultsReport schoolId={schoolId} from={from} to={to} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function DownloadLink({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild variant="outline">
      <a href={href} download>
        <DownloadIcon aria-hidden /> {label}
      </a>
    </Button>
  );
}

function AttendanceReport({ schoolId, from, to }: { schoolId: string; from: string; to: string }) {
  const report = useQuery({
    queryKey: adminKeys.attendance(schoolId, from, to),
    queryFn: () => fetchAttendanceReport(schoolId, from, to),
  });
  if (report.isPending) return <LoadingState label="Loading the attendance report…" />;
  if (report.isError) return <ErrorState onRetry={() => void report.refetch()} />;
  const r = report.data;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle>
              <h2>Attendance by class</h2>
            </CardTitle>
            <CardDescription>
              School-wide rate{' '}
              <span className="font-semibold text-foreground" data-testid="school-rate">
                {rateText(r.totals)}
              </span>
              {r.totals.counted > 0 && ` · ${attendedText(r.totals)}`}. Present and late count as
              attended; excused days are left out.
            </CardDescription>
          </div>
          <DownloadLink
            href={reportExportUrl(schoolId, 'attendance', from, to)}
            label="Download attendance CSV"
          />
        </CardHeader>
        <CardContent>
          {r.classes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No classes in this school yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table data-testid="attendance-report">
                <TableHeader>
                  <TableRow>
                    <TableHead>Class</TableHead>
                    <TableHead>Teacher</TableHead>
                    <TableHead className="text-right">Days taken</TableHead>
                    <TableHead className="text-right">Students</TableHead>
                    <TableHead className="text-right">Attendance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.classes.map((c) => (
                    <TableRow key={c.class.id} data-testid="report-class-row">
                      <TableCell className="font-medium">
                        {c.class.name}
                        {c.class.archived && (
                          <Badge variant="secondary" className="ml-2">
                            Archived
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>{c.class.teacherName}</TableCell>
                      <TableCell className="text-right">{c.daysMarked}</TableCell>
                      <TableCell className="text-right">{c.students}</TableCell>
                      <TableCell className="text-right" data-testid="report-class-rate">
                        {rateText(c.totals)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Lowest attendance</h2>
          </CardTitle>
          <CardDescription>Up to 10 students, per class, in this period.</CardDescription>
        </CardHeader>
        <CardContent>
          {r.lowest.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attendance taken in this period.</p>
          ) : (
            <Table data-testid="lowest-attendance">
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead className="text-right">Attended</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.lowest.map((row) => (
                  <TableRow key={`${row.class.id}:${row.student.id}`}>
                    <TableCell>
                      <div className="font-medium">{row.student.name}</div>
                      <div className="text-sm text-muted-foreground">{row.student.email}</div>
                    </TableCell>
                    <TableCell>{row.class.name}</TableCell>
                    <TableCell className="text-right">{attendedText(row.totals)}</TableCell>
                    <TableCell className="text-right">{rateText(row.totals)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ResultsReport({ schoolId, from, to }: { schoolId: string; from: string; to: string }) {
  const report = useQuery({
    queryKey: adminKeys.results(schoolId, from, to),
    queryFn: () => fetchResultsReport(schoolId, from, to),
  });
  if (report.isPending) return <LoadingState label="Loading the results report…" />;
  if (report.isError) return <ErrorState onRetry={() => void report.refetch()} />;
  const r = report.data;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>Results by class</h2>
          </CardTitle>
          <CardDescription>
            Work returned to students and finished quizzes in this period (best attempt counts). A
            student’s average is their marks out of the marks available.
          </CardDescription>
        </div>
        <DownloadLink
          href={reportExportUrl(schoolId, 'results', from, to)}
          label="Download results CSV"
        />
      </CardHeader>
      <CardContent className="space-y-6">
        {r.classes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No classes in this school yet.</p>
        ) : (
          r.classes.map((c) => (
            <section key={c.class.id} className="space-y-2" data-testid="results-class">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">
                  {c.class.name}{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    · {c.class.teacherName}
                  </span>
                </h3>
                <p className="text-sm text-muted-foreground">
                  {c.gradedItems} graded item{c.gradedItems === 1 ? '' : 's'} · class average{' '}
                  <span className="font-semibold text-foreground" data-testid="class-average">
                    {percentText(c.average)}
                  </span>
                </p>
              </div>
              {c.students.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing graded in this period.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead className="text-right">Graded items</TableHead>
                      <TableHead className="text-right">Marks</TableHead>
                      <TableHead className="text-right">Average</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {c.students.map((s) => (
                      <TableRow key={s.student.id}>
                        <TableCell className="font-medium">{s.student.name}</TableCell>
                        <TableCell className="text-right">{s.items}</TableCell>
                        <TableCell className="text-right">
                          {s.marks} / {s.maxMarks}
                        </TableCell>
                        <TableCell className="text-right">{percentText(s.average)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          ))
        )}
      </CardContent>
    </Card>
  );
}

// ── Settings (S11-5) ───────────────────────────────────────────────────

/** Admin dashboard → System settings: the chosen school's settings. */
export function AdminSettingsPage() {
  const { schools, list, school, choose } = useAdminSchool();
  const settings = useQuery({
    queryKey: adminKeys.settings(school?.id ?? ''),
    queryFn: () => fetchSchoolSettings(school!.id),
    enabled: Boolean(school),
  });
  return (
    <>
      <PageHeader
        title="System settings"
        description="The school’s details and defaults. Changes are recorded in the audit log."
      />
      <SchoolPicker list={list} school={school} choose={choose} />
      {schools.isPending || (school && settings.isPending) ? (
        <LoadingState label="Loading settings…" />
      ) : schools.isError || settings.isError ? (
        <ErrorState
          onRetry={() => {
            void schools.refetch();
            void settings.refetch();
          }}
        />
      ) : !school || !settings.data ? (
        <NoSchool />
      ) : (
        <SettingsForm
          key={`${settings.data.settings.id}:${settings.data.settings.updatedAt}`}
          settings={settings.data.settings}
        />
      )}
    </>
  );
}

/** Time zones the browser knows, with the school's current one always included. */
function timezoneOptions(current: string): string[] {
  const known =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return [...new Set([current, 'UTC', ...known])].sort((a, b) => a.localeCompare(b));
}

function SettingsForm({ settings }: { settings: SchoolSettings }) {
  const queryClient = useQueryClient();
  const [zones] = useState(() => timezoneOptions(settings.timezone));
  const form = useForm({
    resolver: zodResolver(schoolSettingsFormSchema),
    defaultValues: {
      name: settings.name,
      timezone: settings.timezone,
      defaultJoinRequiresApproval: settings.defaultJoinRequiresApproval,
    },
  });
  const save = useMutation({
    mutationFn: (values: {
      name: string;
      timezone: string;
      defaultJoinRequiresApproval: boolean;
    }) => updateSchoolSettings(settings.id, values),
    onSuccess: async () => {
      toast.success('Settings saved');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: adminSchoolsKey }),
      ]);
    },
  });
  const onSubmit = form.handleSubmit((values) => save.mutate(values));
  const errors = form.formState.errors;

  return (
    <Card>
      <CardContent>
        <form onSubmit={(e) => void onSubmit(e)} noValidate data-testid="settings-form">
          <FieldGroup>
            <Field data-invalid={errors.name ? true : undefined}>
              <FieldLabel htmlFor="settings-name">School name</FieldLabel>
              <Input
                id="settings-name"
                aria-invalid={errors.name ? true : undefined}
                {...form.register('name')}
              />
              {errors.name && <FieldError>{errors.name.message}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="settings-code">School code</FieldLabel>
              <Input id="settings-code" value={settings.code} readOnly disabled />
              <FieldDescription>
                Teachers use this code to ask for access. It can’t be changed.
              </FieldDescription>
            </Field>
            <Controller
              control={form.control}
              name="timezone"
              render={({ field }) => (
                <Field data-invalid={errors.timezone ? true : undefined}>
                  <FieldLabel htmlFor="settings-timezone">Time zone</FieldLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="settings-timezone" className="w-full sm:w-80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="max-h-80">
                      {zones.map((zone) => (
                        <SelectItem key={zone} value={zone}>
                          {zone}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.timezone ? (
                    <FieldError>{errors.timezone.message}</FieldError>
                  ) : (
                    <FieldDescription>
                      Decides what “today” is for attendance and reports.
                    </FieldDescription>
                  )}
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="defaultJoinRequiresApproval"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Switch
                    id="settings-approval"
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                  <FieldContent>
                    <Label htmlFor="settings-approval">
                      New classes: approve students before they join
                    </Label>
                    <FieldDescription>
                      The starting choice when a teacher creates a class; teachers can change it.
                      Students new to the school always need approval.
                    </FieldDescription>
                  </FieldContent>
                </Field>
              )}
            />
            <Field>
              <FieldLabel>Status</FieldLabel>
              <div>
                <Badge variant={settings.status === 'ACTIVE' ? 'success' : 'secondary'}>
                  {settings.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                </Badge>
              </div>
            </Field>
            <ActionError error={save.error} />
            <div>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save settings'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

// ── Audit log (S11-6) ──────────────────────────────────────────────────

const ALL = 'all';

/** Admin dashboard → Audit logs: read-only, newest first. */
export function AdminAuditLogPage() {
  const { data: user } = useCurrentUser();
  const isPlatformAdmin = Boolean(
    user?.roles.some((r) => r.role === 'ADMIN' && r.schoolId === null),
  );
  const { schools, list, school } = useAdminSchool();
  const [schoolChoice, setSchoolChoice] = useState<string | null>(null);
  const [draft, setDraft] = useState({ action: ALL, actor: '', from: '', to: '' });
  const [applied, setApplied] = useState(draft);
  // A school administrator always reads one school; the platform administrator may read all.
  const schoolId = schoolChoice === ALL ? null : (schoolChoice ?? school?.id ?? null);
  const filter: AuditFilter = {
    schoolId,
    action: applied.action === ALL ? '' : applied.action,
    actor: applied.actor,
    from: applied.from,
    to: applied.to,
  };
  const log = useInfiniteQuery({
    queryKey: adminKeys.audit(filter),
    queryFn: ({ pageParam }) => fetchAuditLog(filter, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: schools.isSuccess,
  });
  const entries = log.data?.pages.flatMap((p) => p.entries) ?? [];

  return (
    <>
      <PageHeader
        title="Audit logs"
        description="Who changed what, and when. Entries can’t be changed or deleted."
      />
      <Card>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setApplied(draft);
            }}
          >
            {(list.length > 1 || isPlatformAdmin) && (
              <Field className="w-56">
                <FieldLabel htmlFor="audit-school">School</FieldLabel>
                <Select value={schoolChoice ?? school?.id ?? ALL} onValueChange={setSchoolChoice}>
                  <SelectTrigger id="audit-school" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {isPlatformAdmin && (
                      <SelectItem value={ALL}>All schools and platform</SelectItem>
                    )}
                    {list.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field className="w-56">
              <FieldLabel htmlFor="audit-action">Activity</FieldLabel>
              <Select
                value={draft.action}
                onValueChange={(action) => setDraft((d) => ({ ...d, action }))}
              >
                <SelectTrigger id="audit-action" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All activity</SelectItem>
                  {AUDIT_ACTION_GROUPS.map((g) => (
                    <SelectItem key={g.prefix} value={g.prefix}>
                      {g.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field className="w-56">
              <FieldLabel htmlFor="audit-actor">Done by</FieldLabel>
              <Input
                id="audit-actor"
                placeholder="Name or email"
                value={draft.actor}
                onChange={(e) => setDraft((d) => ({ ...d, actor: e.target.value }))}
              />
            </Field>
            <Field className="w-40">
              <FieldLabel htmlFor="audit-from">From</FieldLabel>
              <Input
                id="audit-from"
                type="date"
                value={draft.from}
                onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
              />
            </Field>
            <Field className="w-40">
              <FieldLabel htmlFor="audit-to">To</FieldLabel>
              <Input
                id="audit-to"
                type="date"
                value={draft.to}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
              />
            </Field>
            <Button type="submit" variant="outline">
              Apply filters
            </Button>
          </form>
        </CardContent>
      </Card>
      {schools.isPending || log.isPending ? (
        <LoadingState label="Loading the audit log…" />
      ) : schools.isError || log.isError ? (
        <ErrorState
          onRetry={() => {
            void schools.refetch();
            void log.refetch();
          }}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<ScrollTextIcon aria-hidden />}
          title="No entries"
          description="Nothing recorded matches these filters."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border" data-testid="audit-log">
              {entries.map((e) => (
                <AuditRow key={e.id} entry={e} showSchool={schoolId === null} />
              ))}
            </ul>
            {log.hasNextPage && (
              <div className="p-4">
                <Button
                  variant="outline"
                  disabled={log.isFetchingNextPage}
                  onClick={() => void log.fetchNextPage()}
                >
                  {log.isFetchingNextPage ? 'Loading…' : 'Show older'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}

function AuditRow({ entry: e, showSchool }: { entry: AuditEntry; showSchool: boolean }) {
  return (
    <li className="p-4" data-testid="audit-entry">
      <details>
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-medium text-foreground" data-testid="audit-action">
            {actionText(e.action)}
          </span>
          <span className="text-sm text-muted-foreground">
            by {e.actor ? `${e.actor.name} (${e.actor.email})` : 'Dhiyora'}
            {showSchool && e.school ? ` · ${e.school.name}` : ''}
          </span>
          <span className="ml-auto text-sm text-muted-foreground">{dateTime(e.createdAt)}</span>
        </summary>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <p className="sm:col-span-2 text-muted-foreground">
            {e.action} · {e.entityType} {e.entityId}
            {e.ipAddress ? ` · from ${e.ipAddress}` : ''}
          </p>
          <div>
            <div className="mb-1 font-medium">Before</div>
            <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">
              {auditValueText(e.before)}
            </pre>
          </div>
          <div>
            <div className="mb-1 font-medium">After</div>
            <pre
              className="overflow-x-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap"
              data-testid="audit-after"
            >
              {auditValueText(e.after)}
            </pre>
          </div>
        </div>
      </details>
    </li>
  );
}
