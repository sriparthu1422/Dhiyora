'use client';

import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  LoadingState,
  Textarea,
  toast,
} from '@dhiyora/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { createAccessRequestSchema } from '@dhiyora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { JoinClassCard } from '@/components/classes/join-class-card';
import { MyRequests } from '@/components/classes/student-classes';
import { useCurrentUser } from '@/hooks/use-current-user';
import {
  fetchMyAccessRequests,
  fetchMyInvitations,
  requestTeacherAccess,
  respondToInvitation,
  ROLE_LABEL,
} from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { classKeys, fetchMyEnrollments } from '@/lib/api/classes';

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
}

const STATUS_BADGE = { PENDING: 'info', APPROVED: 'success', REJECTED: 'error' } as const;

/** First steps for a signed-in user who has no role yet (decision D2: no access until approved). */
export function Onboarding() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: user, isPending, signedOut } = useCurrentUser();
  const invitations = useQuery({ queryKey: ['me', 'invitations'], queryFn: fetchMyInvitations });
  const requests = useQuery({
    queryKey: ['me', 'access-requests'],
    queryFn: fetchMyAccessRequests,
  });
  const enrollments = useQuery({ queryKey: classKeys.mine, queryFn: fetchMyEnrollments });

  useEffect(() => {
    if (user && user.roles.length > 0) router.replace('/');
  }, [user, router]);

  const respond = useMutation({
    mutationFn: ({ id, answer }: { id: string; answer: 'accept' | 'decline' }) =>
      respondToInvitation(id, answer),
    onSuccess: async (_data, { answer }) => {
      toast.success(answer === 'accept' ? 'Invitation accepted' : 'Invitation declined');
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      if (answer === 'accept') {
        await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
        await queryClient.invalidateQueries({ queryKey: classKeys.mine });
      }
    },
  });

  if (isPending || signedOut || !user || user.roles.length > 0) {
    return <LoadingState />;
  }

  const pendingInvitations = invitations.data ?? [];

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.name}</h1>
        <p className="text-muted-foreground">
          You are signed in as <strong className="text-foreground">{user.email}</strong> but don’t
          have access to a school yet.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Invitations</h2>
          </CardTitle>
          <CardDescription>Accept an invitation from your school to get access.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {invitations.isPending ? (
            <LoadingState label="Checking for invitations…" />
          ) : pendingInvitations.length === 0 ? (
            <EmptyState
              icon={<MailIcon aria-hidden />}
              title="No invitations yet"
              description={
                <span data-testid="no-invitations">
                  Ask your school to invite <strong>{user.email}</strong>.
                </span>
              }
            />
          ) : (
            <ul className="space-y-3">
              {pendingInvitations.map((invitation) => (
                <li
                  key={invitation.id}
                  data-testid="invitation"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"
                >
                  <div>
                    <p className="font-medium">
                      {invitation.class
                        ? `${invitation.class.name} (${invitation.school.name}) — Student`
                        : `${invitation.school.name} — ${ROLE_LABEL[invitation.role]}`}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Invited by {invitation.invitedBy.name} · expires{' '}
                      {new Date(invitation.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      disabled={respond.isPending}
                      onClick={() => respond.mutate({ id: invitation.id, answer: 'accept' })}
                    >
                      Accept
                    </Button>
                    <Button
                      variant="outline"
                      disabled={respond.isPending}
                      onClick={() => respond.mutate({ id: invitation.id, answer: 'decline' })}
                    >
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {respond.isError && (
            <Alert variant="destructive">
              <AlertDescription>{errorText(respond.error)}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <JoinClassCard />
      {(enrollments.data?.length ?? 0) > 0 && <MyRequests enrollments={enrollments.data!} />}

      <TeacherAccessRequest />

      {(requests.data?.length ?? 0) > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Your requests</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {requests.data?.map((r) => (
                <li
                  key={r.id}
                  data-testid="access-request"
                  className="flex items-center justify-between rounded-lg border border-border px-4 py-3 text-sm"
                >
                  <span>
                    {ROLE_LABEL[r.role]} access — {r.school.name}
                  </span>
                  <Badge variant={STATUS_BADGE[r.status]}>{r.status.toLowerCase()}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <SignOutButton />
    </div>
  );
}

function TeacherAccessRequest() {
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(createAccessRequestSchema),
    defaultValues: { schoolCode: '', message: '' },
  });

  const submit = useMutation({
    mutationFn: requestTeacherAccess,
    onSuccess: async () => {
      form.reset();
      toast.success('Request sent');
      await queryClient.invalidateQueries({ queryKey: ['me', 'access-requests'] });
    },
  });

  const onSubmit = form.handleSubmit((values) =>
    submit.mutate({ schoolCode: values.schoolCode, message: values.message || undefined }),
  );
  const codeError = form.formState.errors.schoolCode?.message;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Are you a teacher?</h2>
        </CardTitle>
        <CardDescription>
          Enter your school’s code to request teacher access. A school administrator will review it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void onSubmit(e)} noValidate>
          <FieldGroup>
            <Field data-invalid={codeError ? true : undefined}>
              <FieldLabel htmlFor="school-code">School code</FieldLabel>
              <Input
                id="school-code"
                autoComplete="off"
                aria-invalid={codeError ? true : undefined}
                {...form.register('schoolCode')}
              />
              {codeError && <FieldError>{codeError}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="request-message">Message (optional)</FieldLabel>
              <Textarea
                id="request-message"
                rows={2}
                maxLength={500}
                {...form.register('message')}
              />
              <FieldDescription>For example, the subjects you teach.</FieldDescription>
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={submit.isPending}>
                {submit.isPending ? 'Sending…' : 'Request teacher access'}
              </Button>
            </div>
            {submit.isError && (
              <Alert variant="destructive">
                <AlertDescription>{errorText(submit.error)}</AlertDescription>
              </Alert>
            )}
            {submit.isSuccess && (
              <p role="status" className="text-sm text-success">
                Request sent. You’ll get access once an administrator approves it.
              </p>
            )}
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
