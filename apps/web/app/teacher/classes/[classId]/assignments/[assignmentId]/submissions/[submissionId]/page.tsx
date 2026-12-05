import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { TeacherSubmissionPage } from '@/components/assignments/grade-submission';

export const metadata = { title: 'Student work — Dhiyora' };

type Props =
  PageProps<'/teacher/classes/[classId]/assignments/[assignmentId]/submissions/[submissionId]'>;

/** The IDs are only known at request time, so they are read inside <Suspense> (Cache Components). */
export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<LoadingState label="Loading the work…" />}>
      <SubmissionPage params={params} />
    </Suspense>
  );
}

async function SubmissionPage({ params }: Pick<Props, 'params'>) {
  const { classId, assignmentId, submissionId } = await params;
  return (
    <TeacherSubmissionPage
      classId={classId}
      assignmentId={assignmentId}
      submissionId={submissionId}
    />
  );
}
