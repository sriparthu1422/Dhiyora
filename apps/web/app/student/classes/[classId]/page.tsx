import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { StudentClassDetail } from '@/components/classes/student-classes';

export const metadata = { title: 'Class — Dhiyora' };

/** The class ID is only known at request time, so it is read inside <Suspense> (Cache Components). */
export default function Page({ params }: PageProps<'/student/classes/[classId]'>) {
  return (
    <Suspense fallback={<LoadingState label="Loading the class…" />}>
      <ClassPage params={params} />
    </Suspense>
  );
}

async function ClassPage({ params }: Pick<PageProps<'/student/classes/[classId]'>, 'params'>) {
  const { classId } = await params;
  return <StudentClassDetail classId={classId} />;
}
