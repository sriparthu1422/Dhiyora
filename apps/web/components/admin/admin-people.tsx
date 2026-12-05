'use client';

import type { AdminUser, RoleName } from '@dhiyora/types';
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
  FieldError,
  FieldLabel,
  Input,
  LoadingState,
  Modal,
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
  Textarea,
  toast,
} from '@dhiyora/ui';
import { SUSPEND_REASON_MAX_LENGTH, suspendUserSchema } from '@dhiyora/validation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GraduationCapIcon, ScrollTextIcon, UserCogIcon } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { ActionError, shortDate } from '@/components/classes/shared';
import { useCurrentUser } from '@/hooks/use-current-user';
import { actionText, pageCount, ROLE_NAME } from '@/lib/admin';
import {
  adminKeys,
  fetchAdminStudents,
  fetchAdminUsers,
  fetchOverview,
  reactivateUser,
  removeRole,
  suspendUser,
  type UsersFilter,
} from '@/lib/api/admin';
import { agoText, rateText } from '@/lib/attendance';
import { SchoolPicker, useAdminSchool } from './school-picker';

function useIsPlatformAdmin(): boolean {
  const { data: user } = useCurrentUser();
  return Boolean(user?.roles.some((r) => r.role === 'ADMIN' && r.schoolId === null));
}

/** Search box that applies on submit, so the list is not reloaded on every key press. */
function SearchBox({
  label,
  value,
  onSearch,
}: {
  label: string;
  value: string;
  onSearch: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  return (
    <form
      className="flex items-end gap-2"
      role="search"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSearch(text.trim());
      }}
    >
      <Field className="w-64">
        <FieldLabel htmlFor="admin-search">{label}</FieldLabel>
        <Input
          id="admin-search"
          type="search"
          placeholder="Name or email"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <Button type="submit" variant="outline">
        Search
      </Button>
    </form>
  );
}

function Pager({
  page,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  const pages = pageCount(total, pageSize);
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-2 pt-4">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="text-sm text-muted-foreground" data-testid="page-status">
        Page {page} of {pages}
      </span>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

function NoSchool() {
  return (
    <EmptyState
      icon={<UserCogIcon aria-hidden />}
      title="No school to manage yet"
      description="Create a school on the Schools page first."
    />
  );
}

// ── Overview (S11-7) ───────────────────────────────────────────────────

/** Figures for the chosen school on the admin home page. */
export function AdminOverviewPanel() {
  const { schools, list, school, choose } = useAdminSchool();
  const overview = useQuery({
    queryKey: adminKeys.overview(school?.id ?? ''),
    queryFn: () => fetchOverview(school!.id),
    enabled: Boolean(school),
  });
  if (schools.isPending || (school && overview.isPending)) {
    return <LoadingState label="Loading the overview…" />;
  }
  if (schools.isError || overview.isError) {
    return (
      <ErrorState
        onRetry={() => {
          void schools.refetch();
          void overview.refetch();
        }}
      />
    );
  }
  if (!school || !overview.data) return null;
  const o = overview.data;
  const figures = [
    { key: 'teachers', label: 'Teachers', value: String(o.counts.teachers) },
    { key: 'students', label: 'Students', value: String(o.counts.students) },
    { key: 'classes', label: 'Active classes', value: String(o.counts.classes) },
    {
      key: 'waiting',
      label: 'Waiting requests',
      value: String(o.pending.joinRequests + o.pending.accessRequests),
      detail: `${o.pending.joinRequests} to join classes · ${o.pending.accessRequests} for teacher access`,
    },
    {
      key: 'attendance',
      label: 'Attendance, last 30 days',
      value: rateText(o.attendance.totals),
      detail:
        o.attendance.totals.counted === 0
          ? 'No attendance taken yet'
          : `${o.attendance.totals.attended} of ${o.attendance.totals.counted} attended`,
    },
  ];
  return (
    <section className="space-y-4" aria-labelledby="overview-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="overview-heading" className="text-lg font-semibold">
          {o.school.name}
        </h2>
        <SchoolPicker list={list} school={school} choose={choose} />
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" data-testid="overview-figures">
        {figures.map((f) => (
          <li key={f.key}>
            <Card className="h-full">
              <CardHeader>
                <CardDescription>{f.label}</CardDescription>
                <CardTitle className="text-2xl" data-testid={`figure-${f.key}`}>
                  {f.value}
                </CardTitle>
                {f.detail && <p className="text-xs text-muted-foreground">{f.detail}</p>}
              </CardHeader>
            </Card>
          </li>
        ))}
      </ul>
      {o.recentActivity && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>
              <h3>Recent activity</h3>
            </CardTitle>
            <Button asChild variant="link" size="sm">
              <Link href="/admin/audit-logs">See the audit log</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {o.recentActivity.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border" data-testid="recent-activity">
                {o.recentActivity.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2 text-sm">
                    <ScrollTextIcon aria-hidden className="size-4 text-muted-foreground" />
                    <span className="flex-1">
                      <span className="font-medium">{e.actor?.name ?? 'Dhiyora'}</span> ·{' '}
                      {actionText(e.action)}
                    </span>
                    <span className="text-xs text-muted-foreground">{agoText(e.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}

// ── Users (S11-1 to S11-3) ─────────────────────────────────────────────

const EMPTY_FILTER: UsersFilter = { q: '', role: '', status: '', page: 1 };

/** Admin dashboard → User management. */
export function AdminUsersPage() {
  const { schools, list, school, choose } = useAdminSchool();
  const isPlatformAdmin = useIsPlatformAdmin();
  const [scope, setScope] = useState<'school' | 'all'>('school');
  const [filter, setFilter] = useState<UsersFilter>(EMPTY_FILTER);
  const schoolId = scope === 'all' ? null : (school?.id ?? null);
  const users = useQuery({
    queryKey: adminKeys.users(schoolId, filter),
    queryFn: () => fetchAdminUsers(schoolId, filter),
    enabled: scope === 'all' || Boolean(school),
    placeholderData: keepPreviousData,
  });
  const update = (change: Partial<UsersFilter>) => setFilter((f) => ({ ...f, page: 1, ...change }));

  return (
    <>
      <PageHeader
        title="User management"
        description="People in your school, their roles and account status. Suspending an account signs the person out at once."
      />
      <div className="flex flex-wrap items-end gap-4">
        {scope === 'school' && <SchoolPicker list={list} school={school} choose={choose} />}
        {isPlatformAdmin && (
          <Field className="w-56">
            <FieldLabel htmlFor="user-scope">Show</FieldLabel>
            <Select
              value={scope}
              onValueChange={(v) => {
                setScope(v as 'school' | 'all');
                update({});
              }}
            >
              <SelectTrigger id="user-scope" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="school">People in this school</SelectItem>
                <SelectItem value="all">Every account</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>
      {schools.isPending ? (
        <LoadingState label="Loading…" />
      ) : schools.isError ? (
        <ErrorState onRetry={() => void schools.refetch()} />
      ) : scope === 'school' && !school ? (
        <NoSchool />
      ) : (
        <Card>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-4">
              <SearchBox label="Search people" value={filter.q} onSearch={(q) => update({ q })} />
              <Field className="w-44">
                <FieldLabel htmlFor="user-role">Role</FieldLabel>
                <Select
                  value={filter.role || 'any'}
                  onValueChange={(v) => update({ role: v === 'any' ? '' : (v as RoleName) })}
                >
                  <SelectTrigger id="user-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any role</SelectItem>
                    <SelectItem value="ADMIN">Administrators</SelectItem>
                    <SelectItem value="TEACHER">Teachers</SelectItem>
                    <SelectItem value="STUDENT">Students</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field className="w-44">
                <FieldLabel htmlFor="user-status">Status</FieldLabel>
                <Select
                  value={filter.status || 'any'}
                  onValueChange={(v) =>
                    update({ status: v === 'any' ? '' : (v as 'ACTIVE' | 'SUSPENDED') })
                  }
                >
                  <SelectTrigger id="user-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any status</SelectItem>
                    <SelectItem value="ACTIVE">Active</SelectItem>
                    <SelectItem value="SUSPENDED">Suspended</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {users.isPending ? (
              <LoadingState label="Loading people…" />
            ) : users.isError ? (
              <ErrorState onRetry={() => void users.refetch()} />
            ) : users.data.users.length === 0 ? (
              <p className="text-sm text-muted-foreground">No one matches these filters.</p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground" data-testid="user-total">
                  {users.data.total} {users.data.total === 1 ? 'person' : 'people'}
                </p>
                <div className="overflow-x-auto">
                  <Table data-testid="users-table">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Person</TableHead>
                        <TableHead>Roles</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {users.data.users.map((u) => (
                        <UserRow
                          key={u.id}
                          user={u}
                          schoolId={schoolId}
                          showSchool={scope === 'all'}
                        />
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <Pager
                  page={users.data.page}
                  total={users.data.total}
                  pageSize={users.data.pageSize}
                  onPage={(page) => setFilter((f) => ({ ...f, page }))}
                />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}

function UserRow({
  user: u,
  schoolId,
  showSchool,
}: {
  user: AdminUser;
  schoolId: string | null;
  showSchool: boolean;
}) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminKeys.all });
  const reactivate = useMutation({
    mutationFn: () => reactivateUser(u.id),
    onSuccess: async () => {
      toast.success(`${u.name} can sign in again`);
      await refresh();
    },
  });
  return (
    <TableRow data-testid="user-row">
      <TableCell>
        <div className="font-medium text-foreground">{u.name}</div>
        <div className="text-sm text-muted-foreground">{u.email}</div>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          {u.roles.map((r) => (
            <Badge key={`${r.role}-${r.schoolId}`} variant="secondary">
              {r.schoolId === null ? 'Platform administrator' : ROLE_NAME[r.role]}
              {showSchool && r.schoolName ? ` · ${r.schoolName}` : ''}
            </Badge>
          ))}
          {u.roles.length === 0 && <span className="text-sm text-muted-foreground">No role</span>}
        </div>
      </TableCell>
      <TableCell>
        {u.status === 'SUSPENDED' ? (
          <Badge variant="error" data-testid="user-status">
            Suspended
          </Badge>
        ) : (
          <Badge variant="success" data-testid="user-status">
            Active
          </Badge>
        )}
      </TableCell>
      <TableCell>{shortDate(u.createdAt)}</TableCell>
      <TableCell>
        <div className="flex flex-wrap justify-end gap-2">
          {u.actions.suspend && <SuspendButton user={u} onDone={refresh} />}
          {u.actions.reactivate && (
            <Button
              size="sm"
              variant="outline"
              disabled={reactivate.isPending}
              onClick={() => reactivate.mutate()}
            >
              Reactivate
            </Button>
          )}
          {schoolId &&
            u.actions.remove.map((role) => (
              <RemoveRoleButton
                key={role}
                user={u}
                role={role}
                schoolId={schoolId}
                onDone={refresh}
              />
            ))}
        </div>
        <ActionError error={reactivate.error} />
      </TableCell>
    </TableRow>
  );
}

function SuspendButton({ user, onDone }: { user: AdminUser; onDone: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const suspend = useMutation({
    mutationFn: (text: string) => suspendUser(user.id, text),
    onSuccess: async () => {
      toast.success(`${user.name} is suspended and signed out`);
      setOpen(false);
      setReason('');
      await onDone();
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          suspend.reset();
          setError(null);
        }
      }}
      trigger={
        <Button size="sm" variant="outline">
          Suspend
        </Button>
      }
      title={`Suspend ${user.name}?`}
      description="They are signed out at once and can’t sign in to any school until an administrator reactivates the account. Nothing is deleted."
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = suspendUserSchema.safeParse({ reason });
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? 'Give a reason');
            return;
          }
          setError(null);
          suspend.mutate(parsed.data.reason);
        }}
      >
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="suspend-reason">Reason</FieldLabel>
          <Textarea
            id="suspend-reason"
            rows={3}
            maxLength={SUSPEND_REASON_MAX_LENGTH}
            value={reason}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setReason(e.target.value)}
          />
          {error ? (
            <FieldError>{error}</FieldError>
          ) : (
            <FieldDescription>Recorded in the audit log.</FieldDescription>
          )}
        </Field>
        <ActionError error={suspend.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive" disabled={suspend.isPending}>
            {suspend.isPending ? 'Suspending…' : 'Suspend account'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const REMOVE_TEXT: Record<RoleName, string> = {
  ADMIN:
    'They will no longer administer this school. The school must keep at least one administrator.',
  TEACHER:
    'They will no longer teach in this school. Their classes must be archived first; everything in them is kept.',
  STUDENT:
    'Their class enrollments in this school end and waiting join requests are declined. Their grades, work and attendance are kept.',
};

function RemoveRoleButton({
  user,
  role,
  schoolId,
  onDone,
}: {
  user: AdminUser;
  role: RoleName;
  schoolId: string;
  onDone: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => removeRole(schoolId, user.id, role),
    onSuccess: async () => {
      toast.success(`${user.name} is no longer a ${ROLE_NAME[role].toLowerCase()} here`);
      setOpen(false);
      await onDone();
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) remove.reset();
      }}
      trigger={
        <Button size="sm" variant="ghost">
          Remove {ROLE_NAME[role].toLowerCase()}
        </Button>
      }
      title={`Remove ${user.name} as ${ROLE_NAME[role].toLowerCase()}?`}
      description={`${REMOVE_TEXT[role]} They can be invited again later.`}
    >
      <ActionError error={remove.error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
          {remove.isPending ? 'Removing…' : 'Remove from school'}
        </Button>
      </div>
    </Modal>
  );
}

// ── Students ───────────────────────────────────────────────────────────

/** Admin dashboard → Student management. */
export function AdminStudentsPage() {
  const { schools, list, school, choose } = useAdminSchool();
  const [filter, setFilter] = useState({ q: '', page: 1 });
  const students = useQuery({
    queryKey: adminKeys.students(school?.id ?? '', filter),
    queryFn: () => fetchAdminStudents(school!.id, filter),
    enabled: Boolean(school),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Student management"
        description="Students in your school, their classes and attendance over the last 30 days."
      />
      <SchoolPicker list={list} school={school} choose={choose} />
      {schools.isPending || (school && students.isPending) ? (
        <LoadingState label="Loading students…" />
      ) : schools.isError || students.isError ? (
        <ErrorState
          onRetry={() => {
            void schools.refetch();
            void students.refetch();
          }}
        />
      ) : !school || !students.data ? (
        <NoSchool />
      ) : (
        <Card>
          <CardContent className="space-y-4">
            <SearchBox
              label="Search students"
              value={filter.q}
              onSearch={(q) => setFilter({ q, page: 1 })}
            />
            {students.data.students.length === 0 ? (
              <EmptyState
                icon={<GraduationCapIcon aria-hidden />}
                title={filter.q ? 'No students match' : 'No students yet'}
                description="Students appear here when a teacher approves them into a class."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table data-testid="students-table">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Student</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Active classes</TableHead>
                        <TableHead className="text-right">Attendance (30 days)</TableHead>
                        <TableHead>Joined</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {students.data.students.map((s) => (
                        <TableRow key={s.userId} data-testid="student-row">
                          <TableCell>
                            <div className="font-medium text-foreground">{s.name}</div>
                            <div className="text-sm text-muted-foreground">{s.email}</div>
                          </TableCell>
                          <TableCell>
                            {s.status === 'SUSPENDED' ? (
                              <Badge variant="error">Suspended</Badge>
                            ) : (
                              <Badge variant="success">Active</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">{s.activeClasses}</TableCell>
                          <TableCell className="text-right" data-testid="student-attendance">
                            {rateText(s.attendance)}
                          </TableCell>
                          <TableCell>{shortDate(s.joinedAt)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <Pager
                  page={students.data.page}
                  total={students.data.total}
                  pageSize={students.data.pageSize}
                  onPage={(page) => setFilter((f) => ({ ...f, page }))}
                />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
