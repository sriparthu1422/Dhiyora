import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { TeacherClassDetail } from '@/components/classes/teacher-class-detail';

export const metadata = { title: 'Class — Dhiyora' };

/** The class ID is only known at request time, so it is read inside <Suspense> (Cache Components). */
export default function Page({ params, searchParams }: PageProps<'/teacher/classes/[classId]'>) {
  return (
    <Suspense fallback={<LoadingState label="Loading the class…" />}>
      <ClassPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ClassPage({
  params,
  searchParams,
}: Pick<PageProps<'/teacher/classes/[classId]'>, 'params' | 'searchParams'>) {
  const [{ classId }, { tab }] = await Promise.all([params, searchParams]);
  return (
    <TeacherClassDetail classId={classId} initialTab={typeof tab === 'string' ? tab : undefined} />
  );
}
