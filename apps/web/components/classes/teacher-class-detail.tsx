'use client';

import type { ClassDetail, ClassEnrollment, SubjectSummary } from '@dhiyora/types';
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
  Modal,
  PageHeader,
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
  Textarea,
  toast,
} from '@dhiyora/ui';
import { createClassInvitationSchema, createClassSchema, subjectSchema } from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArchiveIcon,
  ArrowLeftIcon,
  BookMarkedIcon,
  InboxIcon,
  RefreshCwIcon,
  UsersIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError } from '@/lib/api/client';
import {
  addSubject,
  classAction,
  classKeys,
  decideEnrollment,
  fetchClass,
  fetchClassEnrollments,
  fetchClassInvitations,
  inviteStudent,
  removeSubject,
  renameSubject,
  revokeClassInvitation,
  updateClass,
} from '@/lib/api/classes';
import { ClassAssignmentsTab } from '../assignments/teacher-assignments';
import { ClassAttendance } from '../attendance/attendance';
import { ClassLiveTab } from '../live/live-classes';
import { ClassQuizzesTab } from '../quizzes/teacher-quizzes';
import { ClassResultsTable } from '../results/results';
import { ClassMaterialsCard } from '../materials/materials';
import { ActionError, ClassCode, EnrollmentBadge, shortDate } from './shared';

const TABS = [
  'overview',
  'students',
  'requests',
  'subjects',
  'materials',
  'assignments',
  'quizzes',
  'live',
  'attendance',
  'results',
] as const;

/** Teacher dashboard → a class (Phase 1.6 teacher features). */
export function TeacherClassDetail({
  classId,
  initialTab,
}: {
  classId: string;
  /** From `?tab=` (e.g. the Study materials page links to the Materials tab). */
  initialTab?: string;
}) {
  const klass = useQuery({
    queryKey: classKeys.detail(classId),
    queryFn: () => fetchClass(classId),
  });

  if (klass.isPending) return <LoadingState label="Loading the class…" />;
  if (klass.isError) {
    return klass.error instanceof ApiError && klass.error.status === 404 ? (
      <ErrorState
        title="Class not found"
        description="It may have been removed, or it belongs to another teacher."
        action={
          <Button asChild variant="outline">
            <Link href="/teacher/classes">Back to my classes</Link>
          </Button>
        }
      />
    ) : (
      <ErrorState onRetry={() => void klass.refetch()} />
    );
  }

  const data = klass.data;
  const canTeach = data.viewerRole === 'teach' && data.manage !== null;
  const pending = data.manage?.counts.pendingRequests ?? 0;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="w-fit">
        <Link href="/teacher/classes">
          <ArrowLeftIcon aria-hidden /> My classes
        </Link>
      </Button>
      <PageHeader
        title={data.name}
        description={
          <>
            {data.school.name}
            {data.archived && (
              <Badge variant="secondary" className="ml-2">
                Archived
              </Badge>
            )}
          </>
        }
      />
      {canTeach ? (
        <Tabs defaultValue={TABS.find((t) => t === initialTab) ?? 'overview'} className="gap-4">
          {/* Nine tabs: on phones the row scrolls sideways instead of running off the screen. */}
          <TabsList className="max-w-full justify-start overflow-x-auto">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="students">Students ({data.manage!.counts.students})</TabsTrigger>
            <TabsTrigger value="requests">Requests{pending > 0 ? ` (${pending})` : ''}</TabsTrigger>
            <TabsTrigger value="subjects">Subjects ({data.subjects.length})</TabsTrigger>
            <TabsTrigger value="materials">Materials</TabsTrigger>
            <TabsTrigger value="assignments">Assignments</TabsTrigger>
            <TabsTrigger value="quizzes">Quizzes</TabsTrigger>
            <TabsTrigger value="live">Live classes</TabsTrigger>
            <TabsTrigger value="attendance">Attendance</TabsTrigger>
            <TabsTrigger value="results">Results</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="space-y-4">
            <OverviewTab klass={data} />
          </TabsContent>
          <TabsContent value="students" className="space-y-4">
            <StudentsTab klass={data} />
          </TabsContent>
          <TabsContent value="requests">
            <RequestsTab klass={data} />
          </TabsContent>
          <TabsContent value="subjects">
            <SubjectsTab klass={data} />
          </TabsContent>
          <TabsContent value="materials">
            <ClassMaterialsCard klass={data} manage />
          </TabsContent>
          <TabsContent value="assignments">
            <ClassAssignmentsTab klass={data} />
          </TabsContent>
          <TabsContent value="quizzes">
            <ClassQuizzesTab klass={data} />
          </TabsContent>
          <TabsContent value="live">
            <ClassLiveTab klass={data} />
          </TabsContent>
          <TabsContent value="attendance">
            <ClassAttendance classId={data.id} canExport />
          </TabsContent>
          <TabsContent value="results">
            <ClassResultsTable classId={data.id} />
          </TabsContent>
        </Tabs>
      ) : (
        <ErrorState title="Only the class’s teacher can manage it" />
      )}
    </>
  );
}

/** Refreshes the class and every list that shows it. */
function useRefreshClass(classId: string) {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: classKeys.detail(classId) }),
      queryClient.invalidateQueries({ queryKey: classKeys.enrollments(classId) }),
      queryClient.invalidateQueries({ queryKey: classKeys.invitations(classId) }),
      queryClient.invalidateQueries({ queryKey: classKeys.teaching }),
    ]);
  };
}

// ── Overview: code, settings, details, archive ────────────────────────

function OverviewTab({ klass }: { klass: ClassDetail }) {
  const manage = klass.manage!;
  const refresh = useRefreshClass(klass.id);
  const [confirmRotate, setConfirmRotate] = useState(false);

  const rotate = useMutation({
    mutationFn: () => classAction(klass.id, 'code/rotate'),
    onSuccess: async () => {
      setConfirmRotate(false);
      toast.success('New class code created. The old code no longer works.');
      await refresh();
    },
  });
  const settings = useMutation({
    mutationFn: (input: Parameters<typeof updateClass>[1]) => updateClass(klass.id, input),
    onSuccess: async () => {
      toast.success('Class updated');
      await refresh();
    },
  });
  const archive = useMutation({
    mutationFn: () => classAction(klass.id, klass.archived ? 'restore' : 'archive'),
    onSuccess: async (updated) => {
      toast.success(updated.archived ? 'Class archived' : 'Class restored');
      await refresh();
    },
  });

  const expiry = manage.codeExpiresAt ? new Date(manage.codeExpiresAt) : null;
  const [now] = useState(() => Date.now());
  const expired = expiry !== null && expiry.getTime() <= now;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Class code</h2>
          </CardTitle>
          <CardDescription>
            {klass.archived
              ? 'This class is archived, so nobody can join it.'
              : 'Share this code with your students. They enter it on their dashboard.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ClassCode code={manage.classCode} />
          <p className="text-sm text-muted-foreground" data-testid="code-expiry">
            {expiry
              ? expired
                ? `This code expired on ${shortDate(manage.codeExpiresAt!)}.`
                : `This code works until ${shortDate(manage.codeExpiresAt!)}.`
              : 'This code does not expire.'}
          </p>
          {!klass.archived && (
            <div className="flex flex-wrap gap-2">
              <Modal
                open={confirmRotate}
                onOpenChange={setConfirmRotate}
                trigger={
                  <Button variant="outline">
                    <RefreshCwIcon aria-hidden /> Get a new code
                  </Button>
                }
                title="Replace the class code?"
                description="The current code stops working at once. Students already in the class stay in it."
                footer={
                  <>
                    <Button variant="outline" onClick={() => setConfirmRotate(false)}>
                      Cancel
                    </Button>
                    <Button onClick={() => rotate.mutate()} disabled={rotate.isPending}>
                      {rotate.isPending ? 'Replacing…' : 'Replace code'}
                    </Button>
                  </>
                }
              >
                <ActionError error={rotate.error} />
              </Modal>
              <CodeExpiryForm
                current={manage.codeExpiresAt}
                pending={settings.isPending}
                onSave={(codeExpiresAt) => settings.mutate({ codeExpiresAt })}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Joining</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Field orientation="horizontal">
            <Switch
              id="approval-switch"
              checked={manage.joinRequiresApproval}
              disabled={klass.archived || settings.isPending}
              onCheckedChange={(value) => settings.mutate({ joinRequiresApproval: value })}
            />
            <FieldContent>
              <Label htmlFor="approval-switch">Approve students before they join</Label>
              <FieldDescription>
                When this is off, students already at {klass.school.name} join at once. Students new
                to the school, and students you removed, always need your approval.
              </FieldDescription>
            </FieldContent>
          </Field>
          <div className="mt-3">
            <ActionError error={settings.error} />
          </div>
        </CardContent>
      </Card>

      {!klass.archived && <DetailsForm klass={klass} />}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{klass.archived ? 'Restore class' : 'Archive class'}</h2>
          </CardTitle>
          <CardDescription>
            {klass.archived
              ? 'Restoring lets students join again with the class code.'
              : 'Archived classes cannot be joined or changed. Students and records are kept.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button variant="outline" onClick={() => archive.mutate()} disabled={archive.isPending}>
            <ArchiveIcon aria-hidden /> {klass.archived ? 'Restore class' : 'Archive class'}
          </Button>
          <ActionError error={archive.error} />
        </CardContent>
      </Card>
    </>
  );
}

/** Optional expiry date for the class code (the end of the chosen day, local time). */
function CodeExpiryForm({
  current,
  pending,
  onSave,
}: {
  current: string | null;
  pending: boolean;
  onSave: (codeExpiresAt: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(current ? current.slice(0, 10) : '');
  const today = new Date().toISOString().slice(0, 10);

  function save() {
    if (!date) return;
    const endOfDay = new Date(`${date}T23:59:59`);
    onSave(endOfDay.toISOString());
    setOpen(false);
  }

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant="outline">Set expiry date</Button>}
      title="When should the code stop working?"
      description="After this date, students can no longer join with the code. You can change it at any time."
      footer={
        <>
          {current && (
            <Button
              variant="ghost"
              onClick={() => {
                onSave(null);
                setOpen(false);
              }}
            >
              Remove expiry
            </Button>
          )}
          <Button onClick={save} disabled={!date || pending}>
            Save
          </Button>
        </>
      }
    >
      <Field>
        <FieldLabel htmlFor="code-expiry-date">Last day the code works</FieldLabel>
        <Input
          id="code-expiry-date"
          type="date"
          min={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
    </Modal>
  );
}

function DetailsForm({ klass }: { klass: ClassDetail }) {
  const refresh = useRefreshClass(klass.id);
  const form = useForm({
    resolver: zodResolver(createClassSchema.pick({ name: true, description: true })),
    values: { name: klass.name, description: klass.description ?? '' },
  });
  const save = useMutation({
    mutationFn: (values: { name: string; description?: string | null }) =>
      updateClass(klass.id, values),
    onSuccess: async () => {
      toast.success('Class details saved');
      await refresh();
    },
  });
  const onSubmit = form.handleSubmit((values) => save.mutate(values));
  const errors = form.formState.errors;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Class details</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void onSubmit(e)} noValidate>
          <FieldGroup>
            <Field data-invalid={errors.name ? true : undefined}>
              <FieldLabel htmlFor="edit-class-name">Class name</FieldLabel>
              <Input
                id="edit-class-name"
                aria-invalid={errors.name ? true : undefined}
                {...form.register('name')}
              />
              {errors.name && <FieldError>{errors.name.message}</FieldError>}
            </Field>
            <Field data-invalid={errors.description ? true : undefined}>
              <FieldLabel htmlFor="edit-class-description">Description</FieldLabel>
              <Textarea
                id="edit-class-description"
                rows={3}
                maxLength={1000}
                {...form.register('description')}
              />
              {errors.description && <FieldError>{errors.description.message}</FieldError>}
            </Field>
            <div>
              <Button type="submit" disabled={save.isPending || !form.formState.isDirty}>
                {save.isPending ? 'Saving…' : 'Save details'}
              </Button>
            </div>
            <ActionError error={save.error} />
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

// ── Students: roster, removal, invitations ─────────────────────────────

function StudentsTab({ klass }: { klass: ClassDetail }) {
  const refresh = useRefreshClass(klass.id);
  const enrollments = useQuery({
    queryKey: classKeys.enrollments(klass.id),
    queryFn: () => fetchClassEnrollments(klass.id),
  });
  const [removing, setRemoving] = useState<ClassEnrollment | null>(null);
  const remove = useMutation({
    mutationFn: (enrollment: ClassEnrollment) =>
      decideEnrollment(klass.id, enrollment.id, 'remove'),
    onSuccess: async (_data, enrollment) => {
      setRemoving(null);
      toast.success(`${enrollment.student.name} was removed from the class`);
      await refresh();
    },
  });
  const students = enrollments.data?.filter((e) => e.status === 'ACTIVE') ?? [];

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Students</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {enrollments.isPending ? (
            <LoadingState label="Loading students…" />
          ) : enrollments.isError ? (
            <ErrorState onRetry={() => void enrollments.refetch()} />
          ) : students.length === 0 ? (
            <EmptyState
              icon={<UsersIcon aria-hidden />}
              title="No students yet"
              description="Share the class code, or invite students by email below."
            />
          ) : (
            <Table data-testid="student-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.student.name}</TableCell>
                    <TableCell>{e.student.email}</TableCell>
                    <TableCell>{e.decidedAt ? shortDate(e.decidedAt) : '—'}</TableCell>
                    <TableCell className="text-right">
                      {!klass.archived && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setRemoving(e)}
                          aria-label={`Remove ${e.student.name}`}
                        >
                          Remove
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Modal
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null);
            remove.reset();
          }
        }}
        title={`Remove ${removing?.student.name ?? 'student'} from ${klass.name}?`}
        description="They lose access to this class. If they enter the code again, you’ll need to approve them."
        footer={
          <>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => removing && remove.mutate(removing)}
              disabled={remove.isPending}
            >
              {remove.isPending ? 'Removing…' : 'Remove student'}
            </Button>
          </>
        }
      >
        <ActionError error={remove.error} />
      </Modal>
      {!klass.archived && <InviteStudents klass={klass} />}
    </>
  );
}

function InviteStudents({ klass }: { klass: ClassDetail }) {
  const refresh = useRefreshClass(klass.id);
  const invitations = useQuery({
    queryKey: classKeys.invitations(klass.id),
    queryFn: () => fetchClassInvitations(klass.id),
  });
  const form = useForm({
    resolver: zodResolver(createClassInvitationSchema),
    defaultValues: { email: '' },
  });
  const invite = useMutation({
    mutationFn: (email: string) => inviteStudent(klass.id, email),
    onSuccess: async (invitation) => {
      form.reset();
      toast.success(`Invitation sent to ${invitation.email}`);
      await refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (invitationId: string) => revokeClassInvitation(klass.id, invitationId),
    onSuccess: async () => {
      toast.success('Invitation cancelled');
      await refresh();
    },
  });
  const onSubmit = form.handleSubmit((values) => invite.mutate(values.email));
  const pending = invitations.data?.filter((i) => i.status === 'PENDING') ?? [];
  const emailError = form.formState.errors.email?.message;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Invite students</h2>
        </CardTitle>
        <CardDescription>
          Invited students join as soon as they sign in with this Google email and accept. No email
          is sent, so let them know.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="flex flex-wrap items-start gap-2"
        >
          <Field data-invalid={emailError ? true : undefined} className="max-w-sm">
            <FieldLabel htmlFor="invite-student-email" className="sr-only">
              Student’s Google email
            </FieldLabel>
            <Input
              id="invite-student-email"
              type="email"
              placeholder="student@example.com"
              aria-invalid={emailError ? true : undefined}
              {...form.register('email')}
            />
            {emailError && <FieldError>{emailError}</FieldError>}
          </Field>
          <Button type="submit" disabled={invite.isPending}>
            {invite.isPending ? 'Inviting…' : 'Invite'}
          </Button>
        </form>
        <ActionError error={invite.error ?? revoke.error} />
        {pending.length > 0 && (
          <ul className="space-y-2" data-testid="class-invitations">
            {pending.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-2 text-sm"
              >
                <span>
                  {i.email}{' '}
                  <span className="text-muted-foreground">· expires {shortDate(i.expiresAt)}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(i.id)}
                >
                  Cancel invitation
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ── Requests: approve or reject ────────────────────────────────────────

function RequestsTab({ klass }: { klass: ClassDetail }) {
  const refresh = useRefreshClass(klass.id);
  const enrollments = useQuery({
    queryKey: classKeys.enrollments(klass.id),
    queryFn: () => fetchClassEnrollments(klass.id),
  });
  const decide = useMutation({
    mutationFn: ({
      enrollment,
      decision,
    }: {
      enrollment: ClassEnrollment;
      decision: 'approve' | 'reject';
    }) => decideEnrollment(klass.id, enrollment.id, decision),
    onSuccess: async (_data, { enrollment, decision }) => {
      toast.success(
        decision === 'approve'
          ? `${enrollment.student.name} joined the class`
          : `Request from ${enrollment.student.name} declined`,
      );
      await refresh();
    },
    onError: async () => {
      await refresh();
    },
  });
  const requests = enrollments.data?.filter((e) => e.status === 'PENDING') ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Join requests</h2>
        </CardTitle>
        <CardDescription>
          Requests you don’t answer expire after 14 days. Approving gives the student access to this
          class.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {enrollments.isPending ? (
          <LoadingState label="Loading requests…" />
        ) : enrollments.isError ? (
          <ErrorState onRetry={() => void enrollments.refetch()} />
        ) : requests.length === 0 ? (
          <EmptyState
            icon={<InboxIcon aria-hidden />}
            title="No requests waiting"
            description="When a student enters the class code, their request appears here."
          />
        ) : (
          <ul className="space-y-2" data-testid="join-requests">
            {requests.map((e) => (
              <li
                key={e.id}
                data-testid="join-request"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"
              >
                <div>
                  <p className="font-medium">{e.student.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {e.student.email} · asked {shortDate(e.requestedAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    disabled={decide.isPending || klass.archived}
                    onClick={() => decide.mutate({ enrollment: e, decision: 'approve' })}
                  >
                    Approve
                  </Button>
                  <Button
                    variant="outline"
                    disabled={decide.isPending || klass.archived}
                    onClick={() => decide.mutate({ enrollment: e, decision: 'reject' })}
                  >
                    Decline
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ActionError error={decide.error} />
        <RecentDecisions enrollments={enrollments.data ?? []} />
      </CardContent>
    </Card>
  );
}

function RecentDecisions({ enrollments }: { enrollments: ClassEnrollment[] }) {
  const past = enrollments.filter((e) => e.status !== 'PENDING' && e.status !== 'ACTIVE');
  if (past.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">
        Earlier requests and removed students ({past.length})
      </summary>
      <ul className="mt-2 space-y-1">
        {past.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-2">
            <span>
              {e.student.name} <span className="text-muted-foreground">({e.student.email})</span>
            </span>
            <EnrollmentBadge status={e.status} />
          </li>
        ))}
      </ul>
    </details>
  );
}

// ── Subjects ───────────────────────────────────────────────────────────

function SubjectsTab({ klass }: { klass: ClassDetail }) {
  const refresh = useRefreshClass(klass.id);
  const form = useForm({ resolver: zodResolver(subjectSchema), defaultValues: { name: '' } });
  const add = useMutation({
    mutationFn: (name: string) => addSubject(klass.id, name),
    onSuccess: async (subject) => {
      form.reset();
      toast.success(`Subject “${subject.name}” added`);
      await refresh();
    },
  });
  const onSubmit = form.handleSubmit((values) => add.mutate(values.name));
  const nameError = form.formState.errors.name?.message;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Subjects</h2>
        </CardTitle>
        <CardDescription>
          Subjects taught in this class. Students see them once they’ve joined.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {klass.subjects.length === 0 ? (
          <EmptyState
            icon={<BookMarkedIcon aria-hidden />}
            title="No subjects yet"
            description="Add the subjects you teach in this class."
          />
        ) : (
          <ul className="space-y-2" data-testid="subject-list">
            {klass.subjects.map((s) => (
              <SubjectRow key={s.id} klass={klass} subject={s} />
            ))}
          </ul>
        )}
        {!klass.archived && (
          <form
            onSubmit={(e) => void onSubmit(e)}
            noValidate
            className="flex flex-wrap items-start gap-2"
          >
            <Field data-invalid={nameError ? true : undefined} className="max-w-sm">
              <FieldLabel htmlFor="new-subject" className="sr-only">
                New subject
              </FieldLabel>
              <Input
                id="new-subject"
                placeholder="e.g. Algebra"
                aria-invalid={nameError ? true : undefined}
                {...form.register('name')}
              />
              {nameError && <FieldError>{nameError}</FieldError>}
            </Field>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? 'Adding…' : 'Add subject'}
            </Button>
          </form>
        )}
        <ActionError error={add.error} />
      </CardContent>
    </Card>
  );
}

function SubjectRow({ klass, subject }: { klass: ClassDetail; subject: SubjectSummary }) {
  const refresh = useRefreshClass(klass.id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(subject.name);
  const [confirming, setConfirming] = useState(false);
  const rename = useMutation({
    mutationFn: () => renameSubject(klass.id, subject.id, name),
    onSuccess: async () => {
      setEditing(false);
      toast.success('Subject renamed');
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => removeSubject(klass.id, subject.id),
    onSuccess: async () => {
      setConfirming(false);
      toast.success(`Subject “${subject.name}” removed`);
      await refresh();
    },
  });

  return (
    <li className="space-y-2 rounded-lg border border-border px-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {editing ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              rename.mutate();
            }}
          >
            <Label htmlFor={`rename-${subject.id}`} className="sr-only">
              New name for {subject.name}
            </Label>
            <Input
              id={`rename-${subject.id}`}
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              className="h-8 max-w-xs"
            />
            <Button type="submit" size="sm" disabled={rename.isPending || !name.trim()}>
              Save
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(false);
                setName(subject.name);
                rename.reset();
              }}
            >
              Cancel
            </Button>
          </form>
        ) : (
          <span className="font-medium">{subject.name}</span>
        )}
        {!editing && !klass.archived && (
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Rename
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirming(true)}
              aria-label={`Remove subject ${subject.name}`}
            >
              Remove
            </Button>
          </div>
        )}
      </div>
      <ActionError error={rename.error} />
      <Modal
        open={confirming}
        onOpenChange={(open) => {
          if (!open) {
            setConfirming(false);
            remove.reset();
          }
        }}
        title={`Remove the subject “${subject.name}”?`}
        description="Materials, assignments and quizzes in this subject stay in the class, without a subject."
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => remove.mutate()}
              disabled={remove.isPending}
            >
              {remove.isPending ? 'Removing…' : 'Remove subject'}
            </Button>
          </>
        }
      >
        <ActionError error={remove.error} />
      </Modal>
    </li>
  );
}
