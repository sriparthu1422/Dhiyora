import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { TeacherClassDetail } from '@/components/classes/teacher-class-detail';

export const metadata = { title: 'Class — Dhiyora' };

/** The class ID is only known at request time, so it is read inside <Suspense> (Cache Components). */
export default function Page({ params }: PageProps<'/teacher/classes/[classId]'>) {
  return (
    <Suspense fallback={<LoadingState label="Loading the class…" />}>
      <ClassPage params={params} />
    </Suspense>
  );
}

async function ClassPage({ params }: Pick<PageProps<'/teacher/classes/[classId]'>, 'params'>) {
  const { classId } = await params;
  return <TeacherClassDetail classId={classId} />;
}
