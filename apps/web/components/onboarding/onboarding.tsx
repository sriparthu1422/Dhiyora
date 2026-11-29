'use client';

import { createAccessRequestSchema } from '@dhiyora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { useCurrentUser } from '@/hooks/use-current-user';
import {
  fetchMyAccessRequests,
  fetchMyInvitations,
  requestTeacherAccess,
  respondToInvitation,
  ROLE_LABEL,
} from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';

const button =
  'rounded-full px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky disabled:opacity-60';
const primary = `${button} bg-brand-indigo text-white hover:bg-brand-violet`;
const secondary = `${button} border border-brand-indigo text-brand-indigo hover:bg-brand-lavender`;

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
}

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

  useEffect(() => {
    if (user && user.roles.length > 0) router.replace('/');
  }, [user, router]);

  const respond = useMutation({
    mutationFn: ({ id, answer }: { id: string; answer: 'accept' | 'decline' }) =>
      respondToInvitation(id, answer),
    onSuccess: async (_data, { answer }) => {
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      if (answer === 'accept') {
        await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      }
    },
  });

  if (isPending || signedOut || !user || user.roles.length > 0) {
    return <p className="text-slate-600">Loading…</p>;
  }

  const pendingInvitations = invitations.data ?? [];

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-slate-900">Welcome, {user.name}</h1>
        <p className="text-slate-700">
          You are signed in as <strong>{user.email}</strong> but don’t have access to a school yet.
        </p>
      </header>

      <section aria-labelledby="invitations-heading" className="space-y-3">
        <h2 id="invitations-heading" className="text-lg font-semibold text-brand-indigo">
          Invitations
        </h2>
        {invitations.isPending ? (
          <p className="text-slate-600">Checking for invitations…</p>
        ) : pendingInvitations.length === 0 ? (
          <p data-testid="no-invitations" className="text-slate-600">
            No invitations for this email yet. Ask your school to invite{' '}
            <strong>{user.email}</strong>.
          </p>
        ) : (
          <ul className="space-y-3">
            {pendingInvitations.map((invitation) => (
              <li
                key={invitation.id}
                data-testid="invitation"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-lavender p-4"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {invitation.school.name} — {ROLE_LABEL[invitation.role]}
                  </p>
                  <p className="text-sm text-slate-600">
                    Invited by {invitation.invitedBy.name} · expires{' '}
                    {new Date(invitation.expiresAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={primary}
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ id: invitation.id, answer: 'accept' })}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className={secondary}
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ id: invitation.id, answer: 'decline' })}
                  >
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {respond.isError && (
          <p
            role="alert"
            className="rounded-lg bg-brand-lavender px-4 py-2 text-sm text-brand-indigo"
          >
            {errorText(respond.error)}
          </p>
        )}
      </section>

      <TeacherAccessRequest />

      {(requests.data?.length ?? 0) > 0 && (
        <section aria-labelledby="requests-heading" className="space-y-3">
          <h2 id="requests-heading" className="text-lg font-semibold text-brand-indigo">
            Your requests
          </h2>
          <ul className="space-y-2">
            {requests.data?.map((r) => (
              <li
                key={r.id}
                data-testid="access-request"
                className="flex justify-between rounded-xl border border-brand-lavender px-4 py-3 text-sm"
              >
                <span>
                  {ROLE_LABEL[r.role]} access — {r.school.name}
                </span>
                <span className="font-semibold">{r.status.toLowerCase()}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="students-heading" className="space-y-1">
        <h2 id="students-heading" className="text-lg font-semibold text-brand-indigo">
          Students
        </h2>
        <p className="text-slate-600">
          Joining a class with a class code from your teacher will be available soon.
        </p>
      </section>

      <SignOutButton />
    </div>
  );
}

function TeacherAccessRequest() {
  const queryClient = useQueryClient();
  const [schoolCode, setSchoolCode] = useState('');
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState('');

  const submit = useMutation({
    mutationFn: requestTeacherAccess,
    onSuccess: async () => {
      setSchoolCode('');
      setMessage('');
      await queryClient.invalidateQueries({ queryKey: ['me', 'access-requests'] });
    },
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = createAccessRequestSchema.safeParse({
      schoolCode,
      message: message.trim() || undefined,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Check the school code');
      return;
    }
    setFieldError('');
    submit.mutate(parsed.data);
  }

  return (
    <section aria-labelledby="teacher-request-heading" className="space-y-3">
      <h2 id="teacher-request-heading" className="text-lg font-semibold text-brand-indigo">
        Are you a teacher?
      </h2>
      <p className="text-slate-600">
        Enter your school’s code to request teacher access. A school administrator will review it.
      </p>
      <form onSubmit={handleSubmit} className="space-y-3" noValidate>
        <div className="space-y-1">
          <label htmlFor="school-code" className="block text-sm font-medium text-slate-800">
            School code
          </label>
          <input
            id="school-code"
            value={schoolCode}
            onChange={(e) => setSchoolCode(e.target.value)}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? 'school-code-error' : undefined}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline-2 focus-visible:outline-brand-sky"
          />
          {fieldError && (
            <p id="school-code-error" className="text-sm text-brand-indigo">
              {fieldError}
            </p>
          )}
        </div>
        <div className="space-y-1">
          <label htmlFor="request-message" className="block text-sm font-medium text-slate-800">
            Message (optional)
          </label>
          <textarea
            id="request-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={2}
            maxLength={500}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline-2 focus-visible:outline-brand-sky"
          />
        </div>
        <button type="submit" className={primary} disabled={submit.isPending}>
          {submit.isPending ? 'Sending…' : 'Request teacher access'}
        </button>
        {submit.isError && (
          <p
            role="alert"
            className="rounded-lg bg-brand-lavender px-4 py-2 text-sm text-brand-indigo"
          >
            {errorText(submit.error)}
          </p>
        )}
        {submit.isSuccess && (
          <p role="status" className="text-sm text-brand-violet">
            Request sent. You’ll get access once an administrator approves it.
          </p>
        )}
      </form>
    </section>
  );
}
