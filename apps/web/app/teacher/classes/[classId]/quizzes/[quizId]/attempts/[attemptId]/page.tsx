import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { TeacherAttemptPage } from '@/components/quizzes/attempt-review';

export const metadata = { title: 'Quiz attempt — Dhiyora' };

type Props = PageProps<'/teacher/classes/[classId]/quizzes/[quizId]/attempts/[attemptId]'>;

/** The IDs are only known at request time, so they are read inside <Suspense> (Cache Components). */
export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<LoadingState label="Loading the attempt…" />}>
      <AttemptPage params={params} />
    </Suspense>
  );
}

async function AttemptPage({ params }: Pick<Props, 'params'>) {
  const { classId, quizId, attemptId } = await params;
  return <TeacherAttemptPage classId={classId} quizId={quizId} attemptId={attemptId} />;
}
