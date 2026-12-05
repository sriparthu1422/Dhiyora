import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { TeacherAssignmentPage } from '@/components/assignments/teacher-assignments';

export const metadata = { title: 'Assignment — Dhiyora' };

type Props = PageProps<'/teacher/classes/[classId]/assignments/[assignmentId]'>;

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
  return <TeacherAssignmentPage classId={classId} assignmentId={assignmentId} />;
}
