'use client';

import type { MyEnrollment, MyInvitation } from '@dhiyora/types';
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
  LoadingState,
  PageHeader,
  toast,
} from '@dhiyora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, BookMarkedIcon, BookOpenIcon, MailIcon } from 'lucide-react';
import Link from 'next/link';
import { fetchMyInvitations, respondToInvitation } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { classKeys, fetchClass, fetchMyEnrollments } from '@/lib/api/classes';
import { StudentClassAssignmentsCard } from '../assignments/student-assignments';
import { StudentClassQuizzesCard } from '../quizzes/student-quizzes';
import { ClassMaterialsCard } from '../materials/materials';
import { JoinClassCard } from './join-class-card';
import { ActionError, EnrollmentBadge, shortDate } from './shared';

function useMyEnrollments() {
  return useQuery({ queryKey: classKeys.mine, queryFn: fetchMyEnrollments });
}

/** Student dashboard → My classes (CLS-03). */
export function StudentClassesPage() {
  const enrollments = useMyEnrollments();
  const joined = enrollments.data?.filter((e) => e.status === 'ACTIVE') ?? [];
  const others = enrollments.data?.filter((e) => e.status !== 'ACTIVE') ?? [];

  return (
    <>
      <PageHeader title="My classes" description="Classes you have joined, and joining new ones." />
      <ClassInvitations />
      {enrollments.isPending ? (
        <LoadingState label="Loading your classes…" />
      ) : enrollments.isError ? (
        <ErrorState onRetry={() => void enrollments.refetch()} />
      ) : joined.length === 0 ? (
        <EmptyState
          icon={<BookOpenIcon aria-hidden />}
          title="You haven’t joined a class yet"
          description="Enter the class code from your teacher below."
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="my-classes">
          {joined.map((e) => (
            <li key={e.id}>
              <Link
                href={`/student/classes/${e.class.id}`}
                className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Card className="h-full transition-colors hover:bg-muted">
                  <CardHeader>
                    <CardTitle>
                      <h2>{e.class.name}</h2>
                    </CardTitle>
                    <CardDescription>
                      {e.class.teacher.name} · {e.class.school.name}
                    </CardDescription>
                  </CardHeader>
                  {e.class.subjects.length > 0 && (
                    <CardContent className="flex flex-wrap gap-1">
                      {e.class.subjects.map((s) => (
                        <Badge key={s.id} variant="secondary">
                          {s.name}
                        </Badge>
                      ))}
                    </CardContent>
                  )}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <JoinClassCard />
      {others.length > 0 && <MyRequests enrollments={others} />}
    </>
  );
}

/** Join requests and earlier enrollments that are not active (pending, expired, removed…). */
export function MyRequests({ enrollments }: { enrollments: MyEnrollment[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your requests</h2>
        </CardTitle>
        <CardDescription>
          Your teacher approves requests. Requests not answered within 14 days expire; you can ask
          again with the class code.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2" data-testid="my-requests">
          {enrollments.map((e) => (
            <li
              key={e.id}
              data-testid="my-request"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-3 text-sm"
            >
              <span>
                <span className="font-medium">{e.class.name}</span>{' '}
                <span className="text-muted-foreground">
                  · {e.class.teacher.name} · asked {shortDate(e.requestedAt)}
                </span>
              </span>
              <EnrollmentBadge status={e.status} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Class invitations addressed to the student (accepting joins the class at once). */
function ClassInvitations() {
  const queryClient = useQueryClient();
  const invitations = useQuery({ queryKey: ['me', 'invitations'], queryFn: fetchMyInvitations });
  const respond = useMutation({
    mutationFn: ({
      invitation,
      answer,
    }: {
      invitation: MyInvitation;
      answer: 'accept' | 'decline';
    }) => respondToInvitation(invitation.id, answer),
    onSuccess: async (_data, { invitation, answer }) => {
      toast.success(
        answer === 'accept'
          ? `You joined ${invitation.class?.name ?? 'the class'}`
          : 'Invitation declined',
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['me'] }),
        queryClient.invalidateQueries({ queryKey: classKeys.mine }),
        queryClient.invalidateQueries({ queryKey: ['auth', 'me'] }),
      ]);
    },
  });
  const classInvites = invitations.data?.filter((i) => i.class) ?? [];
  if (classInvites.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Invitations</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="space-y-2">
          {classInvites.map((i) => (
            <li
              key={i.id}
              data-testid="class-invitation"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"
            >
              <div className="flex items-start gap-3">
                <MailIcon aria-hidden className="mt-0.5 size-4 text-primary" />
                <div>
                  <p className="font-medium">{i.class!.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {i.school.name} · invited by {i.invitedBy.name} · expires{' '}
                    {shortDate(i.expiresAt)}
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  disabled={respond.isPending}
                  onClick={() => respond.mutate({ invitation: i, answer: 'accept' })}
                >
                  Accept
                </Button>
                <Button
                  variant="outline"
                  disabled={respond.isPending}
                  onClick={() => respond.mutate({ invitation: i, answer: 'decline' })}
                >
                  Decline
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <ActionError error={respond.error} />
      </CardContent>
    </Card>
  );
}

/** Student dashboard → a class they have joined. */
export function StudentClassDetail({ classId }: { classId: string }) {
  const klass = useQuery({
    queryKey: classKeys.detail(classId),
    queryFn: () => fetchClass(classId),
  });

  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href="/student/classes">
        <ArrowLeftIcon aria-hidden /> My classes
      </Link>
    </Button>
  );
  if (klass.isPending) return <LoadingState label="Loading the class…" />;
  if (klass.isError) {
    return (
      <>
        {back}
        {klass.error instanceof ApiError && klass.error.status === 404 ? (
          <ErrorState
            title="Class not found"
            description="You can open a class once your teacher has approved your request."
          />
        ) : (
          <ErrorState onRetry={() => void klass.refetch()} />
        )}
      </>
    );
  }
  const data = klass.data;
  return (
    <>
      {back}
      <PageHeader title={data.name} description={`${data.teacher.name} · ${data.school.name}`} />
      {data.description && (
        <p className="max-w-prose whitespace-pre-line text-foreground">{data.description}</p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Subjects</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.subjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">Your teacher hasn’t added subjects yet.</p>
          ) : (
            <ul className="flex flex-wrap gap-2" data-testid="class-subjects">
              {data.subjects.map((s) => (
                <li key={s.id}>
                  <Badge variant="secondary">{s.name}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <StudentClassAssignmentsCard classId={data.id} />
      <StudentClassQuizzesCard classId={data.id} />
      <ClassMaterialsCard klass={data} manage={false} />
    </>
  );
}

/** Student dashboard → My subjects, grouped by class. */
export function StudentSubjectsPage() {
  const enrollments = useMyEnrollments();
  const joined = enrollments.data?.filter((e) => e.status === 'ACTIVE') ?? [];
  const withSubjects = joined.filter((e) => e.class.subjects.length > 0);

  return (
    <>
      <PageHeader title="My subjects" description="Subjects in the classes you have joined." />
      {enrollments.isPending ? (
        <LoadingState label="Loading your subjects…" />
      ) : enrollments.isError ? (
        <ErrorState onRetry={() => void enrollments.refetch()} />
      ) : withSubjects.length === 0 ? (
        <EmptyState
          icon={<BookMarkedIcon aria-hidden />}
          title="No subjects yet"
          description={
            joined.length === 0
              ? 'Join a class to see its subjects.'
              : 'Your teachers haven’t added subjects to your classes yet.'
          }
          action={
            <Button asChild variant="outline">
              <Link href="/student/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2" data-testid="my-subjects">
          {withSubjects.map((e) => (
            <Card key={e.id}>
              <CardHeader>
                <CardTitle>
                  <h2>{e.class.name}</h2>
                </CardTitle>
                <CardDescription>{e.class.teacher.name}</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-wrap gap-2">
                  {e.class.subjects.map((s) => (
                    <li key={s.id}>
                      <Badge variant="secondary">{s.name}</Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
