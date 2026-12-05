'use client';

import type { ClassDetail, QuizDetail, TeacherQuiz } from '@dhiyora/types';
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
  Modal,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from '@dhiyora/ui';
import {
  QUIZ_MAX_ATTEMPTS,
  QUIZ_MAX_TIME_LIMIT_MINUTES,
  quizFormSchema,
} from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, ClipboardCheckIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError } from '@/lib/api/client';
import {
  createQuiz,
  deleteQuiz,
  fetchClassQuizzes,
  fetchQuiz,
  fetchQuizAttempts,
  fetchTeachingQuizzes,
  quizKeys,
  setQuizPublished,
  updateQuiz,
} from '@/lib/api/quizzes';
import { ActionError, errorText } from '../classes/shared';
import { QuestionsCard } from './question-editor';
import {
  AvailabilityBadge,
  DraftBadge,
  fromLocalInput,
  QuizTimes,
  ScoreText,
  timeLimitText,
  toLocalInput,
} from './shared';

export const teacherQuizHref = (classId: string, quizId: string) =>
  `/teacher/classes/${classId}/quizzes/${quizId}`;

export const teacherAttemptHref = (classId: string, quizId: string, attemptId: string) =>
  `${teacherQuizHref(classId, quizId)}/attempts/${attemptId}`;

function useRefreshQuizzes() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: quizKeys.all });
}

function QuizListItem({ quiz }: { quiz: TeacherQuiz }) {
  return (
    <li
      className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="quiz"
    >
      <div className="min-w-0 space-y-1">
        <Link
          href={teacherQuizHref(quiz.classId, quiz.id)}
          className="font-medium break-words text-foreground underline-offset-4 hover:underline"
        >
          {quiz.title}
        </Link>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          {quiz.status === 'DRAFT' ? (
            <DraftBadge />
          ) : (
            <AvailabilityBadge availability={quiz.availability} />
          )}
          <span>{quiz.class.name}</span>
          <span aria-hidden>·</span>
          <span>
            {quiz.questionCount} question{quiz.questionCount === 1 ? '' : 's'}, {quiz.totalMarks}{' '}
            marks
          </span>
          <span aria-hidden>·</span>
          <QuizTimes quiz={quiz} />
          {quiz.status === 'PUBLISHED' && (
            <>
              <span aria-hidden>·</span>
              <span data-testid="quiz-counts">
                {quiz.counts.completed} of {quiz.counts.students} done
                {quiz.counts.inProgress > 0 && ` · ${quiz.counts.inProgress} in progress`}
              </span>
            </>
          )}
        </div>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link href={teacherQuizHref(quiz.classId, quiz.id)}>
          Open<span className="sr-only"> {quiz.title}</span>
        </Link>
      </Button>
    </li>
  );
}

// ── Class page: Quizzes tab ───────────────────────────────────────────

export function ClassQuizzesTab({ klass }: { klass: ClassDetail }) {
  const quizzes = useQuery({
    queryKey: quizKeys.forClass(klass.id),
    queryFn: () => fetchClassQuizzes(klass.id),
  });
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>Quizzes</h2>
          </CardTitle>
          <CardDescription>
            New quizzes start as drafts. Students see them once you publish.
          </CardDescription>
        </div>
        {!klass.archived && <NewQuizButton klass={klass} />}
      </CardHeader>
      <CardContent>
        {quizzes.isPending ? (
          <LoadingState label="Loading quizzes…" />
        ) : quizzes.isError ? (
          <ErrorState onRetry={() => void quizzes.refetch()} />
        ) : quizzes.data.quizzes.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheckIcon aria-hidden />}
            title="No quizzes yet"
            description="Create a quiz, add questions, set a closing time, then publish it to the class."
          />
        ) : (
          <ul className="space-y-2" data-testid="quiz-list">
            {(quizzes.data.quizzes as TeacherQuiz[]).map((q) => (
              <QuizListItem key={q.id} quiz={q} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function NewQuizButton({ klass }: { klass: ClassDetail }) {
  const router = useRouter();
  const refresh = useRefreshQuizzes();
  const [open, setOpen] = useState(false);
  const form = useForm<{ title: string }>({
    resolver: zodResolver(quizFormSchema.pick({ title: true })),
    defaultValues: { title: '' },
  });
  const create = useMutation({
    mutationFn: (values: { title: string }) => createQuiz(klass.id, { title: values.title }),
    onSuccess: async (quiz) => {
      toast.success('Draft created. Add questions and a closing time, then publish.');
      await refresh();
      router.push(teacherQuizHref(klass.id, quiz.id));
    },
  });
  const error = form.formState.errors.title;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          form.reset();
          create.reset();
        }
      }}
      trigger={
        <Button>
          <PlusIcon aria-hidden /> New quiz
        </Button>
      }
      title="New quiz"
      description="It is saved as a draft. You add questions and times next."
    >
      <form onSubmit={(e) => void form.handleSubmit((v) => create.mutate(v))(e)} noValidate>
        <FieldGroup>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="new-quiz-title">Title</FieldLabel>
            <Input
              id="new-quiz-title"
              maxLength={200}
              aria-invalid={error ? true : undefined}
              {...form.register('title')}
            />
            {error && <FieldError>{error.message}</FieldError>}
          </Field>
          <ActionError error={create.error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create draft'}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </Modal>
  );
}

// ── Quiz page (teacher) ───────────────────────────────────────────────

export function TeacherQuizPage({ classId, quizId }: { classId: string; quizId: string }) {
  const quiz = useQuery({
    queryKey: quizKeys.detail(classId, quizId),
    queryFn: () => fetchQuiz(classId, quizId),
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href={`/teacher/classes/${classId}?tab=quizzes`}>
        <ArrowLeftIcon aria-hidden /> Back to the class
      </Link>
    </Button>
  );
  if (quiz.isPending) return <LoadingState label="Loading the quiz…" />;
  if (quiz.isError) {
    return (
      <>
        {back}
        {quiz.error instanceof ApiError && quiz.error.status === 404 ? (
          <ErrorState
            title="Quiz not found"
            description="It may have been deleted, or it belongs to another class."
          />
        ) : (
          <ErrorState onRetry={() => void quiz.refetch()} />
        )}
      </>
    );
  }
  const data = quiz.data;
  const canChange = data.viewerRole === 'teach' && !data.class.archived;
  return (
    <>
      {back}
      <PageHeader
        title={data.title}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {data.class.name}
            {data.status === 'DRAFT' ? (
              <DraftBadge />
            ) : (
              <AvailabilityBadge availability={data.availability} />
            )}
            {data.class.archived && <Badge variant="secondary">Archived class</Badge>}
          </span>
        }
        actions={canChange ? <PublishActions quiz={data} /> : undefined}
      />
      {canChange ? <QuizDetailsForm quiz={data} /> : <ReadOnlyDetails quiz={data} />}
      <QuestionsCard quiz={data} canChange={canChange} />
      <AttemptsCard quiz={data} />
    </>
  );
}

function PublishActions({ quiz }: { quiz: QuizDetail }) {
  const router = useRouter();
  const refresh = useRefreshQuizzes();
  const [confirming, setConfirming] = useState(false);
  const publish = useMutation({
    mutationFn: (published: boolean) => setQuizPublished(quiz.classId, quiz.id, published),
    onSuccess: async (updated) => {
      toast.success(
        updated.status === 'PUBLISHED' ? 'Published to the class' : 'Moved back to draft',
      );
      await refresh();
    },
    onError: (error) => toast.error(errorText(error)),
  });
  const remove = useMutation({
    mutationFn: () => deleteQuiz(quiz.classId, quiz.id),
    onSuccess: async () => {
      toast.success(`“${quiz.title}” deleted`);
      router.push(`/teacher/classes/${quiz.classId}?tab=quizzes`);
      await refresh();
    },
  });
  const started = (quiz.counts?.completed ?? 0) + (quiz.counts?.inProgress ?? 0) > 0;

  if (quiz.status === 'PUBLISHED') {
    return started ? null : (
      <Button variant="outline" disabled={publish.isPending} onClick={() => publish.mutate(false)}>
        Move back to draft
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Modal
        open={confirming}
        onOpenChange={(next) => {
          setConfirming(next);
          if (!next) remove.reset();
        }}
        trigger={
          <Button variant="outline">
            <Trash2Icon aria-hidden /> Delete draft
          </Button>
        }
        title="Delete this draft?"
        description={`“${quiz.title}” and its questions will be deleted. This cannot be undone.`}
      >
        <ActionError error={remove.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </Modal>
      <Button disabled={publish.isPending} onClick={() => publish.mutate(true)}>
        {publish.isPending ? 'Publishing…' : 'Publish'}
      </Button>
    </div>
  );
}

type DetailsValues = {
  title: string;
  description: string;
  timeLimitMinutes: string;
  maxAttempts: string;
  opensAt: string;
  closesAt: string;
};

/** Drafts change everything; published quizzes only the title, description and closing time. */
function QuizDetailsForm({ quiz }: { quiz: QuizDetail }) {
  const refresh = useRefreshQuizzes();
  const published = quiz.status === 'PUBLISHED';
  const valuesOf = (q: QuizDetail): DetailsValues => ({
    title: q.title,
    description: q.description,
    timeLimitMinutes: q.timeLimitMinutes === null ? '' : String(q.timeLimitMinutes),
    maxAttempts: String(q.maxAttempts),
    opensAt: toLocalInput(q.opensAt),
    closesAt: toLocalInput(q.closesAt),
  });
  const form = useForm<DetailsValues>({
    resolver: zodResolver(quizFormSchema),
    defaultValues: valuesOf(quiz),
  });
  const save = useMutation({
    mutationFn: (values: DetailsValues) => {
      const dirty = form.formState.dirtyFields;
      // Times are sent only when changed: an unchanged time that has passed is not re-checked.
      const closesAt = dirty.closesAt ? fromLocalInput(values.closesAt) : undefined;
      return updateQuiz(
        quiz.classId,
        quiz.id,
        published
          ? { title: values.title, description: values.description, closesAt }
          : {
              title: values.title,
              description: values.description,
              timeLimitMinutes: values.timeLimitMinutes ? Number(values.timeLimitMinutes) : null,
              maxAttempts: Number(values.maxAttempts),
              opensAt: dirty.opensAt ? fromLocalInput(values.opensAt) : undefined,
              closesAt,
            },
      );
    },
    onSuccess: async (updated) => {
      toast.success('Quiz saved');
      form.reset(valuesOf(updated));
      await refresh();
    },
  });
  const errors = form.formState.errors;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Details</h2>
        </CardTitle>
        <CardDescription>
          {published
            ? 'The quiz is published: only the title, description and closing time can change.'
            : 'Students see these once you publish. A closing time is needed to publish.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(e) => void form.handleSubmit((values) => save.mutate(values))(e)}
          noValidate
          data-testid="quiz-details-form"
        >
          <FieldGroup>
            <Field data-invalid={errors.title ? true : undefined}>
              <FieldLabel htmlFor="quiz-title">Title</FieldLabel>
              <Input
                id="quiz-title"
                maxLength={200}
                aria-invalid={errors.title ? true : undefined}
                {...form.register('title')}
              />
              {errors.title && <FieldError>{errors.title.message}</FieldError>}
            </Field>
            <Field data-invalid={errors.description ? true : undefined}>
              <FieldLabel htmlFor="quiz-description">Description (optional)</FieldLabel>
              <Textarea
                id="quiz-description"
                rows={3}
                maxLength={5000}
                {...form.register('description')}
              />
              {errors.description && <FieldError>{errors.description.message}</FieldError>}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={errors.opensAt ? true : undefined}>
                <FieldLabel htmlFor="quiz-opens">Opens (optional)</FieldLabel>
                <Input
                  id="quiz-opens"
                  type="datetime-local"
                  disabled={published}
                  {...form.register('opensAt')}
                />
                <FieldDescription>Empty: open as soon as it is published.</FieldDescription>
              </Field>
              <Field data-invalid={errors.closesAt ? true : undefined}>
                <FieldLabel htmlFor="quiz-closes">Closes</FieldLabel>
                <Input id="quiz-closes" type="datetime-local" {...form.register('closesAt')} />
                <FieldDescription>Shown in each person’s own time zone.</FieldDescription>
              </Field>
              <Field data-invalid={errors.timeLimitMinutes ? true : undefined}>
                <FieldLabel htmlFor="quiz-time-limit">Time limit in minutes (optional)</FieldLabel>
                <Input
                  id="quiz-time-limit"
                  inputMode="numeric"
                  disabled={published}
                  placeholder="No limit"
                  aria-invalid={errors.timeLimitMinutes ? true : undefined}
                  {...form.register('timeLimitMinutes')}
                />
                <FieldDescription>1 to {QUIZ_MAX_TIME_LIMIT_MINUTES} minutes.</FieldDescription>
                {errors.timeLimitMinutes && (
                  <FieldError>{errors.timeLimitMinutes.message}</FieldError>
                )}
              </Field>
              <Field data-invalid={errors.maxAttempts ? true : undefined}>
                <FieldLabel htmlFor="quiz-attempts">Attempts allowed</FieldLabel>
                <Input
                  id="quiz-attempts"
                  inputMode="numeric"
                  disabled={published}
                  aria-invalid={errors.maxAttempts ? true : undefined}
                  {...form.register('maxAttempts')}
                />
                <FieldDescription>
                  1 to {QUIZ_MAX_ATTEMPTS}. The best score counts.
                </FieldDescription>
                {errors.maxAttempts && <FieldError>{errors.maxAttempts.message}</FieldError>}
              </Field>
            </div>
            <ActionError error={save.error} />
            <div className="flex justify-end">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save details'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

function ReadOnlyDetails({ quiz }: { quiz: QuizDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Details</h2>
        </CardTitle>
        <CardDescription className="flex flex-wrap gap-x-2">
          <QuizTimes quiz={quiz} />
          <span>· {timeLimitText(quiz.timeLimitMinutes)}</span>
          <span>
            · {quiz.maxAttempts} attempt{quiz.maxAttempts === 1 ? '' : 's'}
          </span>
        </CardDescription>
      </CardHeader>
      {quiz.description && (
        <CardContent>
          <p className="whitespace-pre-line text-foreground">{quiz.description}</p>
        </CardContent>
      )}
    </Card>
  );
}

/** Every student of the class with their attempts and best score. */
function AttemptsCard({ quiz }: { quiz: QuizDetail }) {
  const attempts = useQuery({
    queryKey: quizKeys.attempts(quiz.classId, quiz.id),
    queryFn: () => fetchQuizAttempts(quiz.classId, quiz.id),
    enabled: quiz.status === 'PUBLISHED',
  });
  const counts = quiz.counts;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Students’ attempts</h2>
        </CardTitle>
        {counts && quiz.status === 'PUBLISHED' && (
          <CardDescription data-testid="attempt-counts">
            {counts.completed} of {counts.students} done · {counts.inProgress} in progress
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {quiz.status === 'DRAFT' ? (
          <p className="text-sm text-muted-foreground">Publish the quiz to let students take it.</p>
        ) : attempts.isPending ? (
          <LoadingState label="Loading attempts…" />
        ) : attempts.isError ? (
          <ErrorState onRetry={() => void attempts.refetch()} />
        ) : attempts.data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No students in this class yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead className="text-right">Best score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {attempts.data.rows.map((row) => (
                <TableRow key={row.student.id} data-testid="attempt-row">
                  <TableCell>
                    <div className="font-medium text-foreground">{row.student.name}</div>
                    <div className="text-xs text-muted-foreground">{row.student.email}</div>
                    {!row.student.enrolled && (
                      <Badge variant="secondary" className="mt-1">
                        Left the class
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {row.attempts.length === 0 ? (
                      <span className="text-muted-foreground">Not started</span>
                    ) : (
                      <ul className="space-y-1">
                        {row.attempts.map((a) => (
                          <li key={a.id} className="flex flex-wrap items-center gap-2">
                            <Link
                              href={teacherAttemptHref(quiz.classId, quiz.id, a.id)}
                              className="underline-offset-4 hover:underline"
                            >
                              Attempt {a.attemptNumber}
                            </Link>
                            {a.status === 'IN_PROGRESS' ? (
                              <Badge variant="highlight">In progress</Badge>
                            ) : (
                              <span>
                                <ScoreText score={a.score} total={attempts.data.quiz.totalMarks} />
                              </span>
                            )}
                            {a.adjusted && <Badge variant="info">Marks changed</Badge>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-medium" data-testid="best-score">
                    <ScoreText score={row.bestScore} total={attempts.data.quiz.totalMarks} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

// ── Teacher dashboard → Quizzes ───────────────────────────────────────

export function TeacherQuizzesPage() {
  const quizzes = useQuery({ queryKey: quizKeys.teaching, queryFn: fetchTeachingQuizzes });
  return (
    <>
      <PageHeader
        title="Quizzes"
        description="Quizzes in all your classes. Create new ones from a class page."
      />
      {quizzes.isPending ? (
        <LoadingState label="Loading quizzes…" />
      ) : quizzes.isError ? (
        <ErrorState onRetry={() => void quizzes.refetch()} />
      ) : quizzes.data.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheckIcon aria-hidden />}
          title="No quizzes yet"
          description="Open one of your classes and choose the Quizzes tab to create one."
          action={
            <Button asChild variant="outline">
              <Link href="/teacher/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2" data-testid="teacher-quizzes">
          {quizzes.data.map((q) => (
            <QuizListItem key={q.id} quiz={q} />
          ))}
        </ul>
      )}
    </>
  );
}
