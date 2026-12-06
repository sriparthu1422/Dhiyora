'use client';

import type { ClassDetail, LiveSessionsResponse, LiveSessionSummary } from '@dhiyora/types';
import {
  Alert,
  AlertDescription,
  AlertTitle,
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
  Modal,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from '@dhiyora/ui';
import {
  LIVE_DESCRIPTION_MAX_LENGTH,
  LIVE_MAX_DURATION_MINUTES,
  LIVE_MIN_DURATION_MINUTES,
  liveFormSchema,
  type LiveFormValues,
} from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlusIcon, VideoIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { classKeys, fetchTeachingClasses } from '@/lib/api/classes';
import {
  fetchLiveSessions,
  liveKeys,
  liveSessionAction,
  scheduleLiveSession,
  updateLiveSession,
} from '@/lib/api/live';
import { fromLocalInput, toLocalInput } from '../assignments/shared';
import { ActionError, errorText } from '../classes/shared';
import { durationOf, PhaseBadge, roomHref, SessionTime } from './shared';

/** Students' lists check for classes going live every 30 seconds (S13-6). */
const REFRESH_MS = 30_000;

function useRefreshLive() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: liveKeys.all });
}

// ── Lists ─────────────────────────────────────────────────────────────

function SessionGroups({
  data,
  role,
  empty,
}: {
  data: LiveSessionsResponse;
  role: 'teacher' | 'student';
  empty: ReactNode;
}) {
  if (data.live.length + data.upcoming.length + data.past.length === 0) return <>{empty}</>;
  return (
    <div className="space-y-6">
      {data.live.length > 0 && (
        <SessionList title="Live now" sessions={data.live} role={role} testId="live-now" />
      )}
      <SessionList
        title="Upcoming"
        sessions={data.upcoming}
        role={role}
        testId="live-upcoming"
        none="Nothing scheduled."
      />
      {data.past.length > 0 && (
        <SessionList title="Past" sessions={data.past} role={role} testId="live-past" />
      )}
    </div>
  );
}

function SessionList({
  title,
  sessions,
  role,
  testId,
  none,
}: {
  title: string;
  sessions: LiveSessionSummary[];
  role: 'teacher' | 'student';
  testId: string;
  none?: string;
}) {
  return (
    <section className="space-y-2" aria-label={title}>
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{none}</p>
      ) : (
        <ul className="space-y-2" data-testid={testId}>
          {sessions.map((s) => (
            <SessionItem key={s.id} session={s} role={role} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SessionItem({
  session,
  role,
}: {
  session: LiveSessionSummary;
  role: 'teacher' | 'student';
}) {
  return (
    <li
      className="flex flex-col gap-3 rounded-lg border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="live-session"
    >
      <div className="min-w-0 space-y-1">
        <p className="font-medium break-words">{session.title}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <PhaseBadge phase={session.phase} />
          <span>{session.className}</span>
          <span aria-hidden>·</span>
          <SessionTime session={session} />
          {role === 'student' && (
            <>
              <span aria-hidden>·</span>
              <span>{session.hostName}</span>
            </>
          )}
        </div>
        {session.description && (
          <p className="text-sm break-words text-muted-foreground">{session.description}</p>
        )}
      </div>
      {role === 'teacher' ? (
        <TeacherActions session={session} />
      ) : (
        session.actions.join && (
          <Button asChild>
            <Link href={roomHref('student', session.id)}>
              <VideoIcon aria-hidden /> Join<span className="sr-only"> {session.title}</span>
            </Link>
          </Button>
        )
      )}
    </li>
  );
}

function TeacherActions({ session }: { session: LiveSessionSummary }) {
  const router = useRouter();
  const refresh = useRefreshLive();
  const start = useMutation({
    mutationFn: () => liveSessionAction(session.id, 'start'),
    onSuccess: () => {
      // Go to the room straight away (it loads the session itself); the lists refresh meanwhile.
      router.push(roomHref('teacher', session.id));
      void refresh();
    },
    onError: (error) => toast.error(errorText(error)),
  });
  const { actions } = session;
  if (!actions.start && !actions.join && !actions.edit && !actions.cancel && !actions.end) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {actions.start && (
        <Button disabled={start.isPending} onClick={() => start.mutate()}>
          <VideoIcon aria-hidden /> {start.isPending ? 'Starting…' : 'Start'}
          <span className="sr-only"> {session.title}</span>
        </Button>
      )}
      {actions.join && (
        <Button asChild>
          <Link href={roomHref('teacher', session.id)}>
            <VideoIcon aria-hidden /> Enter<span className="sr-only"> {session.title}</span>
          </Link>
        </Button>
      )}
      {actions.end && <EndClassButton session={session} />}
      {actions.edit && <ScheduleDialog session={session} />}
      {actions.cancel && <CancelButton session={session} />}
    </div>
  );
}

export function EndClassButton({
  session,
  onEnded,
}: {
  session: Pick<LiveSessionSummary, 'id' | 'title'>;
  onEnded?: () => void;
}) {
  const refresh = useRefreshLive();
  const [open, setOpen] = useState(false);
  const end = useMutation({
    mutationFn: () => liveSessionAction(session.id, 'end'),
    onSuccess: async () => {
      toast.success('The class has ended. Everyone was disconnected.');
      setOpen(false);
      await refresh();
      onEnded?.();
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) end.reset();
      }}
      trigger={<Button variant="outline">End class</Button>}
      title={`End “${session.title}” for everyone?`}
      description="Everyone in the room is disconnected, and nobody can join again."
    >
      <ActionError error={end.error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => setOpen(false)}>
          Keep it going
        </Button>
        <Button variant="destructive" disabled={end.isPending} onClick={() => end.mutate()}>
          {end.isPending ? 'Ending…' : 'End class'}
        </Button>
      </div>
    </Modal>
  );
}

function CancelButton({ session }: { session: LiveSessionSummary }) {
  const refresh = useRefreshLive();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: () => liveSessionAction(session.id, 'cancel'),
    onSuccess: async () => {
      toast.success('Cancelled. The students have been told.');
      setOpen(false);
      await refresh();
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) cancel.reset();
      }}
      trigger={<Button variant="ghost">Cancel</Button>}
      title={`Cancel “${session.title}”?`}
      description="The students of the class are told it was cancelled. This can’t be undone."
    >
      <ActionError error={cancel.error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => setOpen(false)}>
          Keep it
        </Button>
        <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
          {cancel.isPending ? 'Cancelling…' : 'Cancel the class'}
        </Button>
      </div>
    </Modal>
  );
}

// ── Scheduling form ───────────────────────────────────────────────────

/** Schedule a new live class (choose the class unless one is given), or edit one. */
function ScheduleDialog({
  session,
  klass,
  classes,
}: {
  session?: LiveSessionSummary;
  klass?: Pick<ClassDetail, 'id' | 'name'>;
  classes?: Array<{ id: string; name: string }>;
}) {
  const refresh = useRefreshLive();
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState(klass?.id ?? classes?.[0]?.id ?? '');
  const defaults = (): LiveFormValues => ({
    title: session?.title ?? '',
    description: session?.description ?? '',
    startsAt: session ? toLocalInput(session.scheduledStartAt) : '',
    durationMinutes: String(session ? durationOf(session) : 45),
  });
  const form = useForm<LiveFormValues>({
    resolver: zodResolver(liveFormSchema),
    defaultValues: defaults(),
  });
  const save = useMutation({
    mutationFn: (values: LiveFormValues) => {
      const input = {
        title: values.title,
        description: values.description || null,
        scheduledStartAt: fromLocalInput(values.startsAt)!,
        durationMinutes: Number(values.durationMinutes),
      };
      return session ? updateLiveSession(session.id, input) : scheduleLiveSession(classId, input);
    },
    onSuccess: async () => {
      toast.success(
        session ? 'Saved. The students have been told.' : 'Scheduled. The students have been told.',
      );
      setOpen(false);
      await refresh();
    },
  });
  const errors = form.formState.errors;
  const prefix = session ? `edit-${session.id}` : 'new-live';
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          form.reset(defaults());
          save.reset();
        }
      }}
      trigger={
        session ? (
          <Button variant="outline">
            Edit<span className="sr-only"> {session.title}</span>
          </Button>
        ) : (
          <Button>
            <CalendarPlusIcon aria-hidden /> Schedule a live class
          </Button>
        )
      }
      title={session ? 'Edit live class' : 'Schedule a live class'}
      description={
        session
          ? `${session.className}. If you change the time, the students are told again.`
          : 'The students of the class are told when you save.'
      }
    >
      <form onSubmit={(e) => void form.handleSubmit((v) => save.mutate(v))(e)} noValidate>
        <FieldGroup>
          {!session && !klass && classes && (
            <Field>
              <FieldLabel htmlFor={`${prefix}-class`}>Class</FieldLabel>
              <Select value={classId} onValueChange={setClassId}>
                <SelectTrigger id={`${prefix}-class`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field data-invalid={errors.title ? true : undefined}>
            <FieldLabel htmlFor={`${prefix}-title`}>Title</FieldLabel>
            <Input
              id={`${prefix}-title`}
              maxLength={200}
              aria-invalid={errors.title ? true : undefined}
              {...form.register('title')}
            />
            {errors.title && <FieldError>{errors.title.message}</FieldError>}
          </Field>
          <Field data-invalid={errors.description ? true : undefined}>
            <FieldLabel htmlFor={`${prefix}-description`}>Description (optional)</FieldLabel>
            <Textarea
              id={`${prefix}-description`}
              rows={3}
              maxLength={LIVE_DESCRIPTION_MAX_LENGTH}
              {...form.register('description')}
            />
            {errors.description && <FieldError>{errors.description.message}</FieldError>}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={errors.startsAt ? true : undefined}>
              <FieldLabel htmlFor={`${prefix}-starts`}>Starts</FieldLabel>
              <Input
                id={`${prefix}-starts`}
                type="datetime-local"
                aria-invalid={errors.startsAt ? true : undefined}
                {...form.register('startsAt')}
              />
              {errors.startsAt && <FieldError>{errors.startsAt.message}</FieldError>}
            </Field>
            <Field data-invalid={errors.durationMinutes ? true : undefined}>
              <FieldLabel htmlFor={`${prefix}-length`}>Length (minutes)</FieldLabel>
              <Input
                id={`${prefix}-length`}
                inputMode="numeric"
                aria-invalid={errors.durationMinutes ? true : undefined}
                {...form.register('durationMinutes')}
              />
              {errors.durationMinutes ? (
                <FieldError>{errors.durationMinutes.message}</FieldError>
              ) : (
                <FieldDescription>
                  {LIVE_MIN_DURATION_MINUTES} to {LIVE_MAX_DURATION_MINUTES} minutes.
                </FieldDescription>
              )}
            </Field>
          </div>
          <p className="text-sm text-muted-foreground">
            You can start the class from 15 minutes before its start time.
          </p>
          <ActionError error={save.error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
            <Button type="submit" disabled={save.isPending || (!session && !classId)}>
              {save.isPending ? 'Saving…' : session ? 'Save' : 'Schedule'}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </Modal>
  );
}

function NotSetUp() {
  return (
    <Alert>
      <AlertTitle>Live classes aren’t set up yet</AlertTitle>
      <AlertDescription>
        This server has no live class service. Ask your administrator.
      </AlertDescription>
    </Alert>
  );
}

// ── Teacher: Live class schedule page ────────────────────────────────

export function TeacherLiveClassesPage() {
  const sessions = useQuery({ queryKey: liveKeys.mine, queryFn: () => fetchLiveSessions() });
  const classes = useQuery({ queryKey: classKeys.teaching, queryFn: fetchTeachingClasses });
  const active = (classes.data ?? []).filter((c) => !c.archived);
  return (
    <>
      <PageHeader
        title="Live class schedule"
        description="Schedule live classes for your classes, start them and see who joined."
        actions={
          sessions.data?.enabled && active.length > 0 ? (
            <ScheduleDialog classes={active} />
          ) : undefined
        }
      />
      {sessions.isPending ? (
        <LoadingState label="Loading live classes…" />
      ) : sessions.isError ? (
        <ErrorState onRetry={() => void sessions.refetch()} />
      ) : (
        <>
          {!sessions.data.enabled && <NotSetUp />}
          <SessionGroups
            data={sessions.data}
            role="teacher"
            empty={
              <EmptyState
                icon={<VideoIcon aria-hidden />}
                title="No live classes yet"
                description={
                  active.length > 0
                    ? 'Schedule one for any of your classes. The students are told straight away.'
                    : 'Create a class first. Then you can schedule live classes for it.'
                }
              />
            }
          />
        </>
      )}
    </>
  );
}

// ── Teacher: class page tab ───────────────────────────────────────────

export function ClassLiveTab({ klass }: { klass: ClassDetail }) {
  const sessions = useQuery({
    queryKey: liveKeys.forClass(klass.id),
    queryFn: () => fetchLiveSessions(klass.id),
  });
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>Live classes</h2>
          </CardTitle>
          <CardDescription>Live classes of {klass.name}.</CardDescription>
        </div>
        {!klass.archived && sessions.data?.enabled && <ScheduleDialog klass={klass} />}
      </CardHeader>
      <CardContent className="space-y-4">
        {sessions.isPending ? (
          <LoadingState label="Loading live classes…" />
        ) : sessions.isError ? (
          <ErrorState onRetry={() => void sessions.refetch()} />
        ) : (
          <>
            {!sessions.data.enabled && <NotSetUp />}
            <SessionGroups
              data={sessions.data}
              role="teacher"
              empty={
                <EmptyState
                  icon={<VideoIcon aria-hidden />}
                  title="No live classes yet"
                  description="Schedule one and the students of the class are told."
                />
              }
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ── Student: Upcoming live classes page ───────────────────────────────

export function StudentLiveClassesPage() {
  const sessions = useQuery({
    queryKey: liveKeys.mine,
    queryFn: () => fetchLiveSessions(),
    refetchInterval: REFRESH_MS,
  });
  return (
    <>
      <PageHeader
        title="Upcoming live classes"
        description="Live classes of your classes. Join when your teacher starts one."
      />
      {sessions.isPending ? (
        <LoadingState label="Loading live classes…" />
      ) : sessions.isError ? (
        <ErrorState onRetry={() => void sessions.refetch()} />
      ) : (
        <SessionGroups
          data={sessions.data}
          role="student"
          empty={
            <EmptyState
              icon={<VideoIcon aria-hidden />}
              title="No live classes yet"
              description="When your teacher schedules one, it appears here."
            />
          }
        />
      )}
    </>
  );
}

/** Student dashboard: classes that are live right now (S13-6). Nothing when there are none. */
export function LiveNowCard() {
  const sessions = useQuery({
    queryKey: liveKeys.mine,
    queryFn: () => fetchLiveSessions(),
    refetchInterval: REFRESH_MS,
  });
  const live = sessions.data?.live ?? [];
  if (live.length === 0) return null;
  return (
    <Card data-testid="live-now-card">
      <CardHeader>
        <CardTitle>
          <h2>Live now</h2>
        </CardTitle>
        <CardDescription>
          Your teacher has started {live.length === 1 ? 'a class' : 'classes'}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {live.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">
                <span className="font-medium">{s.title}</span>
                <span className="text-muted-foreground"> · {s.className}</span>
              </span>
              <Button asChild size="sm">
                <Link href={roomHref('student', s.id)}>
                  <VideoIcon aria-hidden /> Join<span className="sr-only"> {s.title}</span>
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
