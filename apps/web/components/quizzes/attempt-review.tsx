'use client';

import type { StaffAttemptDetail } from '@dhiyora/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  Field,
  FieldError,
  FieldLabel,
  Input,
  LoadingState,
  PageHeader,
  toast,
} from '@dhiyora/ui';
import { marksTextSchema } from '@dhiyora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { adjustMarks, fetchQuiz, fetchStaffAttempt, quizKeys } from '@/lib/api/quizzes';
import { ActionError } from '../classes/shared';
import { answerText, dateTime, QUESTION_TYPE_LABEL, QuestionResultLine, ScoreText } from './shared';
import { teacherQuizHref } from './teacher-quizzes';

/** Teacher → a quiz → one student's attempt: answers, marks, and short-answer mark changes. */
export function TeacherAttemptPage({
  classId,
  quizId,
  attemptId,
}: {
  classId: string;
  quizId: string;
  attemptId: string;
}) {
  const attempt = useQuery({
    queryKey: quizKeys.attempt(classId, quizId, attemptId),
    queryFn: () => fetchStaffAttempt(classId, quizId, attemptId),
  });
  const quiz = useQuery({
    queryKey: quizKeys.detail(classId, quizId),
    queryFn: () => fetchQuiz(classId, quizId),
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href={teacherQuizHref(classId, quizId)}>
        <ArrowLeftIcon aria-hidden /> Back to the quiz
      </Link>
    </Button>
  );
  if (attempt.isPending || quiz.isPending) return <LoadingState label="Loading the attempt…" />;
  if (attempt.isError || quiz.isError) {
    const error = attempt.error ?? quiz.error;
    return (
      <>
        {back}
        {error instanceof ApiError && error.status === 404 ? (
          <ErrorState title="Attempt not found" />
        ) : (
          <ErrorState
            onRetry={() => {
              void attempt.refetch();
              void quiz.refetch();
            }}
          />
        )}
      </>
    );
  }
  const a = attempt.data;
  const canChange = quiz.data.viewerRole === 'teach' && !quiz.data.class.archived;
  return (
    <>
      {back}
      <PageHeader
        title={a.student.name}
        description={
          <>
            {a.quiz.title} · Attempt {a.attemptNumber}
          </>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              Score: <ScoreText score={a.score} total={a.quiz.totalMarks} />
            </h2>
          </CardTitle>
          <CardDescription
            className="flex flex-wrap items-center gap-2"
            data-testid="attempt-summary"
          >
            {a.status === 'IN_PROGRESS' ? (
              <Badge variant="highlight">In progress</Badge>
            ) : (
              <Badge variant="success">Submitted</Badge>
            )}
            <span>Started {dateTime(a.startedAt)}</span>
            {a.submittedAt && <span>· Submitted {dateTime(a.submittedAt)}</span>}
            {!a.student.enrolled && <Badge variant="secondary">Left the class</Badge>}
          </CardDescription>
        </CardHeader>
      </Card>
      <AnswersCard attempt={a} classId={classId} quizId={quizId} canChange={canChange} />
    </>
  );
}

function AnswersCard({
  attempt,
  classId,
  quizId,
  canChange,
}: {
  attempt: StaffAttemptDetail;
  classId: string;
  quizId: string;
  canChange: boolean;
}) {
  const queryClient = useQueryClient();
  const results = attempt.results;
  const initial = () =>
    Object.fromEntries(
      (results ?? []).map((r) => [r.questionId, String(r.marksAwarded)]),
    ) as Record<string, string>;
  const [marks, setMarks] = useState<Record<string, string>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (changes: Record<string, number>) =>
      adjustMarks(classId, quizId, attempt.id, changes),
    onSuccess: async (updated) => {
      toast.success('Marks saved');
      setMarks(
        Object.fromEntries(
          (updated.results ?? []).map((r) => [r.questionId, String(r.marksAwarded)]),
        ),
      );
      queryClient.setQueryData(quizKeys.attempt(classId, quizId, attempt.id), updated);
      await queryClient.invalidateQueries({ queryKey: quizKeys.all });
    },
  });

  // The class's teacher may change short-answer marks once submitted (S9-1). The API also checks.
  const canMark =
    canChange && results !== null && attempt.questions.some((q) => q.type === 'SHORT_ANSWER');

  function submit() {
    const next: Record<string, string> = {};
    const changes: Record<string, number> = {};
    for (const q of attempt.questions) {
      if (q.type !== 'SHORT_ANSWER') continue;
      const value = marks[q.id] ?? '';
      const parsed = marksTextSchema.safeParse(value);
      if (!parsed.success) next[q.id] = parsed.error.issues[0]!.message;
      else if (Number(value) > q.marks) next[q.id] = `Use at most ${q.marks}`;
      else changes[q.id] = Number(value);
    }
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate(changes);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Answers</h2>
        </CardTitle>
        {canMark && (
          <CardDescription>
            Short answers were marked against your accepted answers. You can change their marks.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-3"
          data-testid="attempt-answers"
        >
          <ol className="space-y-3">
            {attempt.questions.map((q, index) => {
              const result = results?.find((r) => r.questionId === q.id);
              const answer = attempt.answers[q.id];
              const editable = canMark && q.type === 'SHORT_ANSWER';
              return (
                <li
                  key={q.id}
                  className="space-y-2 rounded-lg border border-border px-4 py-3"
                  data-testid="answer"
                >
                  <p className="text-sm text-muted-foreground">
                    Question {index + 1} · {QUESTION_TYPE_LABEL[q.type]} · {q.marks} mark
                    {q.marks === 1 ? '' : 's'}
                  </p>
                  <p className="font-medium whitespace-pre-line text-foreground">{q.prompt}</p>
                  <p className="text-sm">
                    <span className="text-muted-foreground">Answer: </span>
                    <span className="break-words whitespace-pre-line text-foreground">
                      {answerText(
                        { type: q.type, options: q.type === 'MULTIPLE_CHOICE' ? q.options : null },
                        answer,
                      )}
                    </span>
                  </p>
                  {result && <QuestionResultLine result={result} marks={q.marks} />}
                  {editable && (
                    <Field data-invalid={errors[q.id] ? true : undefined} className="max-w-48">
                      <FieldLabel htmlFor={`marks-${q.id}`}>
                        Marks for question {index + 1}
                      </FieldLabel>
                      <Input
                        id={`marks-${q.id}`}
                        inputMode="decimal"
                        value={marks[q.id] ?? ''}
                        aria-invalid={errors[q.id] ? true : undefined}
                        onChange={(e) => setMarks((m) => ({ ...m, [q.id]: e.target.value }))}
                      />
                      {errors[q.id] && <FieldError>{errors[q.id]}</FieldError>}
                    </Field>
                  )}
                </li>
              );
            })}
          </ol>
          <ActionError error={save.error} />
          {canMark && (
            <div className="flex justify-end">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save marks'}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
