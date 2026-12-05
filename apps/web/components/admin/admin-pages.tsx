'use client';

import type { AccessRequestSummary, InvitableRole } from '@dhiyora/types';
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
  FieldGroup,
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
import { createInvitationSchema, createSchoolSchema } from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenIcon, BuildingIcon, UserPlusIcon, UsersIcon } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { ActionError, shortDate } from '@/components/classes/shared';
import { useCurrentUser } from '@/hooks/use-current-user';
import {
  decideAccessRequest,
  fetchSchoolAccessRequests,
  fetchSchoolInvitations,
  inviteToSchool,
  revokeSchoolInvitation,
  ROLE_LABEL,
} from '@/lib/api/access';
import {
  classKeys,
  createSchool,
  fetchSchoolClasses,
  fetchSchoolTeachers,
} from '@/lib/api/classes';
import { adminSchoolsKey, SchoolPicker, useAdminSchool } from './school-picker';

function NoSchool() {
  return (
    <EmptyState
      icon={<BuildingIcon aria-hidden />}
      title="No school to manage yet"
      description="Create a school on the Schools page first."
    />
  );
}

// ── Schools (SCH-01) ───────────────────────────────────────────────────

/** Admin dashboard → Schools. Only the platform administrator creates schools (S6-1). */
export function AdminSchoolsPage() {
  const { data: user } = useCurrentUser();
  const { schools } = useAdminSchool();
  const isPlatformAdmin = user?.roles.some((r) => r.role === 'ADMIN' && r.schoolId === null);

  return (
    <>
      <PageHeader
        title="Schools"
        description={
          isPlatformAdmin
            ? 'Every school on Dhiyora. Each school’s data is kept separate from the others.'
            : 'The schools you administer.'
        }
      />
      {isPlatformAdmin && <CreateSchoolCard />}
      {schools.isPending ? (
        <LoadingState label="Loading schools…" />
      ) : schools.isError ? (
        <ErrorState onRetry={() => void schools.refetch()} />
      ) : schools.data.length === 0 ? (
        <EmptyState
          icon={<BuildingIcon aria-hidden />}
          title="No schools yet"
          description="Create the first school above."
        />
      ) : (
        <Card>
          <CardContent>
            <Table data-testid="school-table">
              <TableHeader>
                <TableRow>
                  <TableHead>School</TableHead>
                  <TableHead>Code</TableHead>
                  <TableHead className="text-right">Teachers</TableHead>
                  <TableHead className="text-right">Students</TableHead>
                  <TableHead className="text-right">Classes</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {schools.data.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">
                      {s.name}
                      {s.status !== 'ACTIVE' && (
                        <Badge variant="secondary" className="ml-2">
                          Inactive
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="font-mono">{s.code}</TableCell>
                    <TableCell className="text-right">{s.counts.teachers}</TableCell>
                    <TableCell className="text-right">{s.counts.students}</TableCell>
                    <TableCell className="text-right">{s.counts.classes}</TableCell>
                    <TableCell>{shortDate(s.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function CreateSchoolCard() {
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(createSchoolSchema),
    defaultValues: { name: '', code: '' },
  });
  const create = useMutation({
    mutationFn: createSchool,
    onSuccess: async (school) => {
      form.reset();
      toast.success(`School “${school.name}” created`);
      await queryClient.invalidateQueries({ queryKey: adminSchoolsKey });
    },
  });
  const onSubmit = form.handleSubmit((values) => create.mutate(values));
  const errors = form.formState.errors;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Create a school</h2>
        </CardTitle>
        <CardDescription>
          After creating it, invite the school’s administrator or teachers on the Teachers page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void onSubmit(e)} noValidate>
          <FieldGroup className="sm:flex-row sm:items-start">
            <Field data-invalid={errors.name ? true : undefined}>
              <FieldLabel htmlFor="school-name">School name</FieldLabel>
              <Input
                id="school-name"
                placeholder="Greenfield High School"
                aria-invalid={errors.name ? true : undefined}
                {...form.register('name')}
              />
              {errors.name && <FieldError>{errors.name.message}</FieldError>}
            </Field>
            <Field data-invalid={errors.code ? true : undefined}>
              <FieldLabel htmlFor="school-code-new">School code</FieldLabel>
              <Input
                id="school-code-new"
                placeholder="greenfield-high"
                autoComplete="off"
                aria-invalid={errors.code ? true : undefined}
                {...form.register('code')}
              />
              {errors.code ? (
                <FieldError>{errors.code.message}</FieldError>
              ) : (
                <FieldDescription>Teachers enter this code to request access.</FieldDescription>
              )}
            </Field>
            <Button type="submit" className="sm:mt-6" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create school'}
            </Button>
          </FieldGroup>
          <div className="mt-3">
            <ActionError error={create.error} />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// ── Teachers: invitations, access requests, teacher list ───────────────

/** Admin dashboard → Teachers. */
export function AdminTeachersPage() {
  const { schools, list, school, choose } = useAdminSchool();

  return (
    <>
      <PageHeader
        title="Teachers"
        description="Invite teachers and administrators, and review requests for teacher access."
      />
      <SchoolPicker list={list} school={school} choose={choose} />
      {schools.isPending ? (
        <LoadingState label="Loading…" />
      ) : schools.isError ? (
        <ErrorState onRetry={() => void schools.refetch()} />
      ) : !school ? (
        <NoSchool />
      ) : (
        <TeachersForSchool key={school.id} schoolId={school.id} schoolName={school.name} />
      )}
    </>
  );
}

function TeachersForSchool({ schoolId, schoolName }: { schoolId: string; schoolName: string }) {
  const queryClient = useQueryClient();
  const keys = {
    teachers: ['schools', schoolId, 'teachers'] as const,
    invitations: ['schools', schoolId, 'invitations'] as const,
    requests: ['schools', schoolId, 'access-requests'] as const,
  };
  const teachers = useQuery({
    queryKey: keys.teachers,
    queryFn: () => fetchSchoolTeachers(schoolId),
  });
  const invitations = useQuery({
    queryKey: keys.invitations,
    queryFn: () => fetchSchoolInvitations(schoolId),
  });
  const requests = useQuery({
    queryKey: keys.requests,
    queryFn: () => fetchSchoolAccessRequests(schoolId, 'PENDING'),
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['schools', schoolId] }),
      queryClient.invalidateQueries({ queryKey: adminSchoolsKey }),
    ]);

  const form = useForm({
    resolver: zodResolver(createInvitationSchema),
    defaultValues: { email: '', role: 'TEACHER' as InvitableRole },
  });
  const invite = useMutation({
    mutationFn: (values: { email: string; role: InvitableRole }) =>
      inviteToSchool(schoolId, values),
    onSuccess: async (invitation) => {
      form.reset({ email: '', role: invitation.role as InvitableRole });
      toast.success(`Invitation created for ${invitation.email}`);
      await refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (invitationId: string) => revokeSchoolInvitation(schoolId, invitationId),
    onSuccess: async () => {
      toast.success('Invitation cancelled');
      await refresh();
    },
  });
  const decide = useMutation({
    mutationFn: ({
      request,
      decision,
    }: {
      request: AccessRequestSummary;
      decision: 'approve' | 'reject';
    }) => decideAccessRequest(schoolId, request.id, decision),
    onSuccess: async (_data, { request, decision }) => {
      toast.success(
        decision === 'approve'
          ? `${request.user.name} is now a teacher at ${schoolName}`
          : `Request from ${request.user.name} declined`,
      );
      await refresh();
    },
  });
  const onSubmit = form.handleSubmit((values) => invite.mutate(values));
  const emailError = form.formState.errors.email?.message;
  const pendingInvitations = invitations.data?.filter((i) => i.status === 'PENDING') ?? [];

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Invite a teacher or administrator</h2>
          </CardTitle>
          <CardDescription>
            They get access when they sign in with this Google email and accept. No email is sent,
            so let them know. Invitations expire after 14 days.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={(e) => void onSubmit(e)}
            noValidate
            className="flex flex-wrap items-start gap-2"
          >
            <Field data-invalid={emailError ? true : undefined} className="max-w-sm">
              <FieldLabel htmlFor="invite-email" className="sr-only">
                Google email
              </FieldLabel>
              <Input
                id="invite-email"
                type="email"
                placeholder="teacher@example.com"
                aria-invalid={emailError ? true : undefined}
                {...form.register('email')}
              />
              {emailError && <FieldError>{emailError}</FieldError>}
            </Field>
            <Controller
              control={form.control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger aria-label="Role" className="w-40" data-testid="invite-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TEACHER">Teacher</SelectItem>
                    <SelectItem value="ADMIN">Administrator</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
            <Button type="submit" disabled={invite.isPending}>
              <UserPlusIcon aria-hidden /> {invite.isPending ? 'Inviting…' : 'Invite'}
            </Button>
          </form>
          <ActionError error={invite.error ?? revoke.error} />
          {pendingInvitations.length > 0 && (
            <ul className="space-y-2" data-testid="school-invitations">
              {pendingInvitations.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-2 text-sm"
                >
                  <span>
                    {i.email} <Badge variant="secondary">{ROLE_LABEL[i.role]}</Badge>{' '}
                    <span className="text-muted-foreground">
                      · expires {shortDate(i.expiresAt)}
                    </span>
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

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Requests for teacher access</h2>
          </CardTitle>
          <CardDescription>
            People who entered your school’s code and asked to teach here.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {requests.isPending ? (
            <LoadingState label="Loading requests…" />
          ) : requests.isError ? (
            <ErrorState onRetry={() => void requests.refetch()} />
          ) : requests.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No requests waiting.</p>
          ) : (
            <ul className="space-y-2" data-testid="access-requests">
              {requests.data.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"
                >
                  <div>
                    <p className="font-medium">{r.user.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {r.user.email} · asked {shortDate(r.createdAt)}
                    </p>
                    {r.message && <p className="mt-1 text-sm">“{r.message}”</p>}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ request: r, decision: 'approve' })}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="outline"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ request: r, decision: 'reject' })}
                    >
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <ActionError error={decide.error} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Teachers at {schoolName}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {teachers.isPending ? (
            <LoadingState label="Loading teachers…" />
          ) : teachers.isError ? (
            <ErrorState onRetry={() => void teachers.refetch()} />
          ) : teachers.data.length === 0 ? (
            <EmptyState
              icon={<UsersIcon aria-hidden />}
              title="No teachers yet"
              description="Invite your first teacher above."
            />
          ) : (
            <Table data-testid="teacher-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead className="text-right">Classes</TableHead>
                  <TableHead>Since</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {teachers.data.map((t) => (
                  <TableRow key={t.userId}>
                    <TableCell className="font-medium">
                      {t.name}
                      {t.title && <span className="text-muted-foreground"> · {t.title}</span>}
                    </TableCell>
                    <TableCell>{t.email}</TableCell>
                    <TableCell className="text-right">{t.classCount}</TableCell>
                    <TableCell>{shortDate(t.joinedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}

// ── Classes (read-only overview) ───────────────────────────────────────

/** Admin dashboard → Classes: every class in the school (read-only in Sprint 6). */
export function AdminClassesPage() {
  const { schools, list, school, choose } = useAdminSchool();
  const classes = useQuery({
    queryKey: classKeys.school(school?.id ?? ''),
    queryFn: () => fetchSchoolClasses(school!.id),
    enabled: Boolean(school),
  });

  return (
    <>
      <PageHeader
        title="Classes"
        description="Every class in the school. Teachers manage their own classes."
      />
      <SchoolPicker list={list} school={school} choose={choose} />
      {schools.isPending || (school && classes.isPending) ? (
        <LoadingState label="Loading classes…" />
      ) : schools.isError || classes.isError ? (
        <ErrorState
          onRetry={() => {
            void schools.refetch();
            void classes.refetch();
          }}
        />
      ) : !school ? (
        <NoSchool />
      ) : (classes.data ?? []).length === 0 ? (
        <EmptyState
          icon={<BookOpenIcon aria-hidden />}
          title="No classes yet"
          description="Classes appear here when teachers create them."
        />
      ) : (
        <Card>
          <CardContent>
            <Table data-testid="school-classes">
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead>Teacher</TableHead>
                  <TableHead className="text-right">Students</TableHead>
                  <TableHead className="text-right">Waiting</TableHead>
                  <TableHead className="text-right">Subjects</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {classes.data!.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">
                      {c.name}
                      {c.archived && (
                        <Badge variant="secondary" className="ml-2">
                          Archived
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{c.teacher.name}</TableCell>
                    <TableCell className="text-right">{c.counts.students}</TableCell>
                    <TableCell className="text-right">{c.counts.pendingRequests}</TableCell>
                    <TableCell className="text-right">{c.counts.subjects}</TableCell>
                    <TableCell>{shortDate(c.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}
