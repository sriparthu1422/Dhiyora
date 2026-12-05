import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { StudentAttemptPage } from '@/components/quizzes/student-quizzes';

export const metadata = { title: 'Quiz — Dhiyora' };

type Props = PageProps<'/student/classes/[classId]/quizzes/[quizId]/attempts/[attemptId]'>;

/** The IDs are only known at request time, so they are read inside <Suspense> (Cache Components). */
export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<LoadingState label="Loading the quiz…" />}>
      <AttemptPage params={params} />
    </Suspense>
  );
}

async function AttemptPage({ params }: Pick<Props, 'params'>) {
  const { classId, quizId, attemptId } = await params;
  return <StudentAttemptPage classId={classId} quizId={quizId} attemptId={attemptId} />;
}
