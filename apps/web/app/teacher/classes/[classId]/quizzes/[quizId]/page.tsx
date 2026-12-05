import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { TeacherQuizPage } from '@/components/quizzes/teacher-quizzes';

export const metadata = { title: 'Quiz — Dhiyora' };

type Props = PageProps<'/teacher/classes/[classId]/quizzes/[quizId]'>;

/** The IDs are only known at request time, so they are read inside <Suspense> (Cache Components). */
export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<LoadingState label="Loading the quiz…" />}>
      <QuizPage params={params} />
    </Suspense>
  );
}

async function QuizPage({ params }: Pick<Props, 'params'>) {
  const { classId, quizId } = await params;
  return <TeacherQuizPage classId={classId} quizId={quizId} />;
}
