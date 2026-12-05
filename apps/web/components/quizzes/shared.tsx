'use client';

import type {
  MyQuizProgress,
  QuestionResult,
  QuestionType,
  QuizAvailability,
  QuizSummary,
} from '@dhiyora/types';
import { Badge } from '@dhiyora/ui';
import { CheckCircle2Icon, XCircleIcon } from 'lucide-react';
import { dateTime, marksText } from '../assignments/shared';

export { answerText, timeLimitText } from '@/lib/quizzes';

export {
  dateTime,
  DraftBadge,
  fromLocalInput,
  marksText,
  toLocalInput,
} from '../assignments/shared';

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  MULTIPLE_CHOICE: 'Multiple choice',
  TRUE_FALSE: 'True or false',
  SHORT_ANSWER: 'Short answer',
};

/** "Opens 10 Dec, 09:00 · Closes 12 Dec, 17:00" */
export function QuizTimes({ quiz }: { quiz: Pick<QuizSummary, 'opensAt' | 'closesAt'> }) {
  return (
    <span>
      {quiz.opensAt && <>Opens {dateTime(quiz.opensAt)} · </>}
      {quiz.closesAt ? <>Closes {dateTime(quiz.closesAt)}</> : 'No closing time'}
    </span>
  );
}

const AVAILABILITY = {
  upcoming: ['Upcoming', 'secondary'],
  open: ['Open', 'success'],
  closed: ['Closed', 'secondary'],
} as const satisfies Record<QuizAvailability, readonly [string, string]>;

export function AvailabilityBadge({ availability }: { availability: QuizAvailability }) {
  const [label, variant] = AVAILABILITY[availability];
  return (
    <Badge variant={variant} data-testid="quiz-availability">
      {label}
    </Badge>
  );
}

/** The student's standing: In progress, Done, Open, Upcoming or Closed. */
export function MyQuizBadge({
  quiz,
  mine,
}: {
  quiz: Pick<QuizSummary, 'availability'>;
  mine: MyQuizProgress;
}) {
  let label: string;
  let variant: 'secondary' | 'info' | 'success' | 'highlight' | 'warning';
  if (mine.inProgressId) [label, variant] = ['In progress', 'highlight'];
  else if (mine.bestScore !== null) [label, variant] = ['Done', 'success'];
  else if (quiz.availability === 'upcoming') [label, variant] = ['Upcoming', 'secondary'];
  else if (quiz.availability === 'closed') [label, variant] = ['Missed', 'warning'];
  else [label, variant] = ['To do', 'info'];
  return (
    <Badge variant={variant} data-testid="my-quiz-status">
      {label}
    </Badge>
  );
}

/** "6 / 10" or "—". */
export function ScoreText({ score, total }: { score: number | null; total: number }) {
  return <>{score === null ? '—' : marksText(score, total)}</>;
}

/** Marks for one question after marking, with the correct answer (S9-4). */
export function QuestionResultLine({ result, marks }: { result: QuestionResult; marks: number }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="question-result">
      {result.correct ? (
        <CheckCircle2Icon aria-hidden className="size-4 text-success" />
      ) : (
        <XCircleIcon aria-hidden className="size-4 text-destructive" />
      )}
      <span className="font-medium text-foreground">
        {marksText(result.marksAwarded, marks)} marks
      </span>
      {result.adjusted && <Badge variant="info">Marked by your teacher</Badge>}
      <span className="text-muted-foreground">Correct answer: {result.correctAnswer}</span>
    </div>
  );
}
