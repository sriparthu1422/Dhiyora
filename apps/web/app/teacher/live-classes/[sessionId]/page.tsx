import { LoadingState } from '@dhiyora/ui';
import { Suspense } from 'react';
import { LiveRoomPage } from '@/components/live/live-room';

export const metadata = { title: 'Live class — Dhiyora' };

/** The session ID is only known at request time, so it is read inside <Suspense> (Cache Components). */
export default function Page({ params }: PageProps<'/teacher/live-classes/[sessionId]'>) {
  return (
    <Suspense fallback={<LoadingState label="Loading the class…" />}>
      <RoomPage params={params} />
    </Suspense>
  );
}

async function RoomPage({
  params,
}: Pick<PageProps<'/teacher/live-classes/[sessionId]'>, 'params'>) {
  const { sessionId } = await params;
  return <LiveRoomPage sessionId={sessionId} role="teacher" />;
}
