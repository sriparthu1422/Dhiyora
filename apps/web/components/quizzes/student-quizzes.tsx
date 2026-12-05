'use client';

import type {
  AttemptView,
  QuizAnswer,
  QuizDetail,
  StudentQuestion,
  StudentQuiz,
} from '@dhiyora/types';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  toast,
} from '@dhiyora/ui';
import { STUDENT_ANSWER_MAX_LENGTH } from '@dhiyora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, ClipboardCheckIcon, TimerIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import {
  fetchAttempt,
  fetchClassQuizzes,
  fetchMyQuizzes,
  fetchQuiz,
  quizKeys,
  saveAnswers,
  startAttempt,
  submitAttempt,
} from '@/lib/api/quizzes';
import { resultKeys } from '@/lib/api/results';
import { countdownText } from '@/lib/quizzes';
import { ActionError } from '../classes/shared';
import {
  answerText,
  dateTime,
  MyQuizBadge,
  QuestionResultLine,
  QuizTimes,
  ScoreText,
  timeLimitText,
} from './shared';

const studentQuizHref = (classId: string, quizId: string) =>
  `/student/classes/${classId}/quizzes/${quizId}`;
const studentAttemptHref = (classId: string, quizId: string, attemptId: string) =>
  `${studentQuizHref(classId, quizId)}/attempts/${attemptId}`;

function StudentQuizItem({ quiz, showClass }: { quiz: StudentQuiz; showClass: boolean }) {
  return (
    <li
      className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="quiz"
    >
      <div className="min-w-0 space-y-1">
        <Link
          href={studentQuizHref(quiz.classId, quiz.id)}
          className="font-medium break-words text-foreground underline-offset-4 hover:underline"
        >
          {quiz.title}
        </Link>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <MyQuizBadge quiz={quiz} mine={quiz.mine} />
          {showClass && <span>{quiz.class.name}</span>}
          <QuizTimes quiz={quiz} />
          {quiz.mine.bestScore !== null && (
            <span className="font-medium text-foreground" data-testid="my-best-score">
              <ScoreText score={quiz.mine.bestScore} total={quiz.totalMarks} />
            </span>
          )}
        </div>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link href={studentQuizHref(quiz.classId, quiz.id)}>
          Open<span className="sr-only"> {quiz.title}</span>
        </Link>
      </Button>
    </li>
  );
}

/** Student class page → Quizzes. */
export function StudentClassQuizzesCard({ classId }: { classId: string }) {
  const quizzes = useQuery({
    queryKey: quizKeys.forClass(classId),
    queryFn: () => fetchClassQuizzes(classId),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Quizzes</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {quizzes.isPending ? (
          <LoadingState label="Loading quizzes…" />
        ) : quizzes.isError ? (
          <ErrorState onRetry={() => void quizzes.refetch()} />
        ) : quizzes.data.quizzes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Your teacher hasn’t published any quizzes in this class yet.
          </p>
        ) : (
          <ul className="space-y-2" data-testid="quiz-list">
            {(quizzes.data.quizzes as StudentQuiz[]).map((q) => (
              <StudentQuizItem key={q.id} quiz={q} showClass={false} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Student dashboard → Quizzes: published quizzes of every class they have joined. */
export function StudentQuizzesPage() {
  const quizzes = useQuery({ queryKey: quizKeys.mine, queryFn: fetchMyQuizzes });
  return (
    <>
      <PageHeader title="Quizzes" description="Quizzes from your classes, closing soonest first." />
      {quizzes.isPending ? (
        <LoadingState label="Loading quizzes…" />
      ) : quizzes.isError ? (
        <ErrorState onRetry={() => void quizzes.refetch()} />
      ) : quizzes.data.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheckIcon aria-hidden />}
          title="No quizzes yet"
          description="When your teachers publish quizzes, they appear here."
          action={
            <Button asChild variant="outline">
              <Link href="/student/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2" data-testid="my-quizzes">
          {quizzes.data.map((q) => (
            <StudentQuizItem key={q.id} quiz={q} showClass />
          ))}
        </ul>
      )}
    </>
  );
}

// ── Quiz page (student) ───────────────────────────────────────────────

export function StudentQuizPage({ classId, quizId }: { classId: string; quizId: string }) {
  const quiz = useQuery({
    queryKey: quizKeys.detail(classId, quizId),
    queryFn: () => fetchQuiz(classId, quizId),
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href={`/student/classes/${classId}`}>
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
            description="It may have been withdrawn, or you are no longer in this class."
          />
        ) : (
          <ErrorState onRetry={() => void quiz.refetch()} />
        )}
      </>
    );
  }
  const q = quiz.data;
  return (
    <>
      {back}
      <PageHeader
        title={q.title}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {q.class.name}
            {q.mine && <MyQuizBadge quiz={q} mine={q.mine} />}
          </span>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>About this quiz</h2>
          </CardTitle>
          <CardDescription className="flex flex-wrap gap-x-2" data-testid="quiz-facts">
            <QuizTimes quiz={q} />
            <span>· {timeLimitText(q.timeLimitMinutes)}</span>
            <span>
              · {q.questionCount} question{q.questionCount === 1 ? '' : 's'}, {q.totalMarks} marks
            </span>
            <span>
              · {q.maxAttempts} attempt{q.maxAttempts === 1 ? '' : 's'}
              {q.maxAttempts > 1 && ', best score counts'}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {q.description && <p className="whitespace-pre-line text-foreground">{q.description}</p>}
          {q.mine && <StartOrContinue quiz={q} />}
        </CardContent>
      </Card>
      {q.mine && q.mine.attempts.length > 0 && <MyAttemptsCard quiz={q} />}
    </>
  );
}

function StartOrContinue({ quiz }: { quiz: QuizDetail }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const mine = quiz.mine!;
  const start = useMutation({
    mutationFn: () => startAttempt(quiz.classId, quiz.id),
    onSuccess: async (attempt) => {
      queryClient.setQueryData(quizKeys.attempt(quiz.classId, quiz.id, attempt.id), attempt);
      await queryClient.invalidateQueries({ queryKey: quizKeys.all });
      router.push(studentAttemptHref(quiz.classId, quiz.id, attempt.id));
    },
  });
  if (mine.inProgressId) {
    return (
      <Button asChild>
        <Link href={studentAttemptHref(quiz.classId, quiz.id, mine.inProgressId)}>
          Continue the quiz
        </Link>
      </Button>
    );
  }
  if (!mine.canStart) {
    let reason: string;
    if (quiz.class.archived) reason = 'This class is archived.';
    else if (quiz.availability === 'upcoming') reason = `It opens ${dateTime(quiz.opensAt!)}.`;
    else if (quiz.availability === 'closed') reason = 'This quiz has closed.';
    else reason = 'You have used all your attempts.';
    return <p className="text-sm text-muted-foreground">{reason}</p>;
  }
  return (
    <div className="space-y-3">
      {quiz.timeLimitMinutes !== null && (
        <Alert>
          <AlertDescription>
            Once you start, you have {timeLimitText(quiz.timeLimitMinutes)} (and no later than the
            closing time). Your answers are saved as you go and submitted when time runs out.
          </AlertDescription>
        </Alert>
      )}
      <ActionError error={start.error} />
      <Button onClick={() => start.mutate()} disabled={start.isPending}>
        {start.isPending
          ? 'Starting…'
          : mine.attempts.length > 0
            ? `Start attempt ${mine.attempts.length + 1}`
            : 'Start the quiz'}
      </Button>
      {quiz.maxAttempts > 1 && (
        <p className="text-sm text-muted-foreground">
          {mine.attemptsLeft} attempt{mine.attemptsLeft === 1 ? '' : 's'} left.
        </p>
      )}
    </div>
  );
}

function MyAttemptsCard({ quiz }: { quiz: QuizDetail }) {
  const mine = quiz.mine!;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your attempts</h2>
        </CardTitle>
        {mine.bestScore !== null && (
          <CardDescription data-testid="my-best">
            Best score: <ScoreText score={mine.bestScore} total={quiz.totalMarks} />
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {mine.attempts.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-2"
              data-testid="my-attempt"
            >
              <span>
                Attempt {a.attemptNumber} ·{' '}
                {a.status === 'IN_PROGRESS' ? (
                  'In progress'
                ) : (
                  <ScoreText score={a.score} total={quiz.totalMarks} />
                )}
              </span>
              <Button asChild variant="outline" size="sm">
                <Link href={studentAttemptHref(quiz.classId, quiz.id, a.id)}>
                  {a.status === 'IN_PROGRESS' ? 'Continue' : 'View'}
                  <span className="sr-only"> attempt {a.attemptNumber}</span>
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

// ── Attempt page (student) ────────────────────────────────────────────

export function StudentAttemptPage({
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
    queryFn: () => fetchAttempt(classId, quizId, attemptId),
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href={studentQuizHref(classId, quizId)}>
        <ArrowLeftIcon aria-hidden /> Back to the quiz
      </Link>
    </Button>
  );
  if (attempt.isPending) return <LoadingState label="Loading the quiz…" />;
  if (attempt.isError) {
    return (
      <>
        {back}
        {attempt.error instanceof ApiError && attempt.error.status === 404 ? (
          <ErrorState title="Attempt not found" />
        ) : (
          <ErrorState onRetry={() => void attempt.refetch()} />
        )}
      </>
    );
  }
  const a = attempt.data;
  return (
    <>
      {back}
      <PageHeader title={a.quizTitle} description={`Attempt ${a.attemptNumber}`} />
      {a.status === 'IN_PROGRESS' ? (
        <TakeQuiz key={a.id} attempt={a} />
      ) : (
        <AttemptResult attempt={a} />
      )}
    </>
  );
}

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';

/**
 * Answering. The countdown uses the server's clock (S9-2): the difference between the server's
 * time and this device's time is measured once and applied to every tick. Answers are saved a
 * moment after each change; when time runs out the answers are submitted.
 */
function TakeQuiz({ attempt }: { attempt: AttemptView }) {
  const queryClient = useQueryClient();
  const { classId, quizId, id } = attempt;
  // Stable across renders: the countdown re-renders twice a second, and a new key would restart
  // the autosave timer each time, so answers would only be saved on submit.
  const key = useMemo(() => quizKeys.attempt(classId, quizId, id), [classId, quizId, id]);
  const [answers, setAnswers] = useState<Record<string, QuizAnswer>>(attempt.answers);
  const pending = useRef<Record<string, QuizAnswer | null>>({});
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [confirming, setConfirming] = useState(false);
  const deadline = attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null;
  const serverNow = new Date(attempt.serverNow).getTime();
  // Time left as the server saw it; the countdown below keeps it current.
  const [remaining, setRemaining] = useState(deadline === null ? null : deadline - serverNow);
  const submitted = useRef(false);

  const finish = useCallback(
    (view: AttemptView) => {
      queryClient.setQueryData(key, view);
      void queryClient.invalidateQueries({ queryKey: quizKeys.all });
      void queryClient.invalidateQueries({ queryKey: resultKeys.all });
    },
    [queryClient, key],
  );

  /** On "time is up" or "already submitted", show the attempt as the server has it. */
  const reload = useCallback(async () => {
    finish(await fetchAttempt(classId, quizId, id));
  }, [finish, classId, quizId, id]);

  const flush = useCallback(async () => {
    const changes = pending.current;
    if (Object.keys(changes).length === 0) return;
    pending.current = {};
    setSaveState('saving');
    try {
      await saveAnswers(classId, quizId, id, changes);
      setSaveState(Object.keys(pending.current).length > 0 ? 'unsaved' : 'saved');
    } catch (error) {
      pending.current = { ...changes, ...pending.current };
      setSaveState('error');
      if (error instanceof ApiError && error.status === 409) await reload();
    }
  }, [classId, quizId, id, reload]);

  // Save a second after the last change.
  useEffect(() => {
    if (saveState !== 'unsaved') return;
    const timer = setTimeout(() => void flush(), 1000);
    return () => clearTimeout(timer);
  }, [saveState, answers, flush]);

  const submit = useMutation({
    mutationFn: () => {
      submitted.current = true;
      const changes = pending.current;
      pending.current = {};
      return submitAttempt(classId, quizId, id, { ...answers, ...changes });
    },
    onSuccess: (view) => {
      toast.success('Quiz submitted');
      finish(view);
    },
    onError: async (error) => {
      submitted.current = false;
      if (error instanceof ApiError && error.status === 409) await reload();
    },
  });

  const { mutate: submitNow } = submit;

  // The countdown; at zero the answers are submitted. The difference between the server's clock
  // and this device's clock is measured whenever a fresh server time arrives.
  useEffect(() => {
    if (deadline === null) return;
    const offset = serverNow - Date.now();
    const timer = setInterval(() => {
      const left = deadline - (Date.now() + offset);
      setRemaining(left);
      if (left <= 0 && !submitted.current) {
        submitted.current = true;
        submitNow();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [deadline, serverNow, submitNow]);

  function answer(questionId: string, value: QuizAnswer | null) {
    setAnswers((current) => {
      const next = { ...current };
      if (value === null) delete next[questionId];
      else next[questionId] = value;
      return next;
    });
    pending.current[questionId] = value;
    setSaveState('unsaved');
  }

  const unanswered = attempt.questions.filter((q) => answers[q.id] === undefined).length;
  const lowTime = remaining !== null && remaining < 60_000;
  return (
    <>
      <div
        className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/95 px-4 py-2 shadow-sm backdrop-blur"
        data-testid="quiz-bar"
      >
        {remaining === null ? (
          <span className="text-sm text-muted-foreground">No time limit</span>
        ) : (
          <span
            className={`flex items-center gap-2 font-medium ${lowTime ? 'text-destructive' : 'text-foreground'}`}
            role="timer"
            aria-live={lowTime ? 'polite' : 'off'}
            data-testid="quiz-timer"
          >
            <TimerIcon aria-hidden className="size-4" /> {countdownText(remaining)} left
          </span>
        )}
        <span
          className="text-sm text-muted-foreground"
          aria-live="polite"
          data-testid="save-status"
        >
          {saveState === 'saving'
            ? 'Saving…'
            : saveState === 'unsaved'
              ? 'Changes not saved yet'
              : saveState === 'error'
                ? 'Not saved — check your connection'
                : 'All answers saved'}
        </span>
      </div>
      <form
        noValidate
        // Enter in an answer box must not submit: the button below asks first.
        onSubmit={(e) => e.preventDefault()}
        className="space-y-4"
        data-testid="quiz-form"
      >
        {attempt.questions.map((q, index) => (
          <QuestionCard
            key={q.id}
            question={q}
            index={index}
            value={answers[q.id]}
            disabled={submit.isPending}
            onChange={(value) => answer(q.id, value)}
          />
        ))}
        <ActionError error={submit.error} />
        <div className="flex justify-end">
          <Modal
            open={confirming}
            onOpenChange={setConfirming}
            trigger={
              <Button type="button" disabled={submit.isPending}>
                {submit.isPending ? 'Submitting…' : 'Submit answers'}
              </Button>
            }
            title="Submit your answers?"
            description={
              unanswered > 0
                ? `${unanswered} question${unanswered === 1 ? ' is' : 's are'} not answered. You cannot change your answers after submitting.`
                : 'You cannot change your answers after submitting.'
            }
          >
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)}>
                Keep answering
              </Button>
              <Button
                onClick={() => {
                  setConfirming(false);
                  submit.mutate();
                }}
              >
                Submit
              </Button>
            </div>
          </Modal>
        </div>
      </form>
    </>
  );
}

function QuestionCard({
  question,
  index,
  value,
  disabled,
  onChange,
}: {
  question: StudentQuestion;
  index: number;
  value: QuizAnswer | undefined;
  disabled: boolean;
  onChange: (value: QuizAnswer | null) => void;
}) {
  const name = `question-${question.id}`;
  const heading = (
    <>
      <span className="block text-sm font-normal text-muted-foreground">
        Question {index + 1} · {question.marks} mark{question.marks === 1 ? '' : 's'}
      </span>
      <span className="block font-medium whitespace-pre-line text-foreground">
        {question.prompt}
      </span>
    </>
  );
  const choices =
    question.type === 'MULTIPLE_CHOICE'
      ? (question.options ?? []).map((o) => ({ value: o.id as QuizAnswer, label: o.text }))
      : question.type === 'TRUE_FALSE'
        ? [
            { value: true as QuizAnswer, label: 'True' },
            { value: false as QuizAnswer, label: 'False' },
          ]
        : null;
  return (
    <Card data-testid="quiz-question">
      <CardContent className="pt-6">
        {choices ? (
          <fieldset className="space-y-3">
            <legend className="mb-3">{heading}</legend>
            {choices.map((choice) => (
              <label
                key={String(choice.value)}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-foreground has-checked:border-primary has-checked:bg-primary/5"
              >
                <input
                  type="radio"
                  name={name}
                  className="size-4 accent-primary"
                  checked={value === choice.value}
                  disabled={disabled}
                  onChange={() => onChange(choice.value)}
                />
                <span className="break-words">{choice.label}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <div className="space-y-3">
            <label htmlFor={name} className="block">
              {heading}
            </label>
            <Input
              id={name}
              maxLength={STUDENT_ANSWER_MAX_LENGTH}
              autoComplete="off"
              disabled={disabled}
              value={typeof value === 'string' ? value : ''}
              onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** After submitting: the score (S9-4), and per-question results once the quiz has closed. */
function AttemptResult({ attempt }: { attempt: AttemptView }) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 data-testid="attempt-score">
              Your score: <ScoreText score={attempt.score} total={attempt.totalMarks} />
            </h2>
          </CardTitle>
          <CardDescription>
            {attempt.submittedAt && <>Submitted {dateTime(attempt.submittedAt)}. </>}
            {attempt.review
              ? 'Here is how each question was marked.'
              : 'You can see which answers were right once the quiz closes.'}
          </CardDescription>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Your answers</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3" data-testid="my-answers">
            {attempt.questions.map((q, index) => {
              const result = attempt.review?.find((r) => r.questionId === q.id);
              return (
                <li key={q.id} className="space-y-2 rounded-lg border border-border px-4 py-3">
                  <p className="text-sm text-muted-foreground">
                    Question {index + 1} · {q.marks} mark{q.marks === 1 ? '' : 's'}
                  </p>
                  <p className="font-medium whitespace-pre-line text-foreground">{q.prompt}</p>
                  <p className="text-sm">
                    <span className="text-muted-foreground">Your answer: </span>
                    <span className="break-words text-foreground">
                      {answerText(q, attempt.answers[q.id])}
                    </span>
                  </p>
                  {result && <QuestionResultLine result={result} marks={q.marks} />}
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>
    </>
  );
}
