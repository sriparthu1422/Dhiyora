import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { StudentAssignmentPage } from '@/components/assignments/student-assignments';

export const metadata = { title: 'Assignment — Dhiyora' };

type Props = PageProps<'/student/classes/[classId]/assignments/[assignmentId]'>;

/** The IDs are only known at request time, so they are read inside <Suspense> (Cache Components). */
export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<LoadingState label="Loading the assignment…" />}>
      <AssignmentPage params={params} />
    </Suspense>
  );
}

async function AssignmentPage({ params }: Pick<Props, 'params'>) {
  const { classId, assignmentId } = await params;
  return <StudentAssignmentPage classId={classId} assignmentId={assignmentId} />;
}
