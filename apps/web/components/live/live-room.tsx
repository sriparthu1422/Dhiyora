'use client';

import type { LiveSessionDetail } from '@dhiyora/types';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  LoadingState,
  PageHeader,
} from '@dhiyora/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ConnectionState,
  DisconnectReason,
  type Participant,
  Room,
  RoomEvent,
} from 'livekit-client';
import { ArrowLeftIcon, UsersIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { fetchLiveSession, joinLiveSession, liveKeys } from '@/lib/api/live';
import { errorText } from '../classes/shared';
import { EndClassButton } from './live-classes';
import { PhaseBadge, SessionTime } from './shared';

type Role = 'teacher' | 'student';

interface Person {
  identity: string;
  name: string;
  host: boolean;
  me: boolean;
}

/** Why the room closed for this person, in words. Null: they left themselves. */
function goneReason(reason: DisconnectReason | undefined): string | null {
  switch (reason) {
    case DisconnectReason.CLIENT_INITIATED:
      return null;
    case DisconnectReason.ROOM_DELETED:
    case DisconnectReason.ROOM_CLOSED:
      return 'The class has ended.';
    case DisconnectReason.PARTICIPANT_REMOVED:
      return 'You were removed from this class.';
    case DisconnectReason.DUPLICATE_IDENTITY:
      return 'You joined this class in another tab or device, so this one was disconnected.';
    default:
      return 'The connection was lost.';
  }
}

function isHost(p: Participant): boolean {
  try {
    return (JSON.parse(p.metadata ?? '{}') as { role?: string }).role === 'HOST';
  } catch {
    return false;
  }
}

function peopleIn(room: Room): Person[] {
  const all = [room.localParticipant, ...room.remoteParticipants.values()];
  return all
    .map((p) => ({
      identity: p.identity,
      name: p.name || 'Someone',
      host: isHost(p),
      me: p === room.localParticipant,
    }))
    .sort((a, b) => (a.host !== b.host ? (a.host ? -1 : 1) : a.name.localeCompare(b.name)));
}

const STATE_LABEL: Record<ConnectionState, string> = {
  [ConnectionState.Connecting]: 'Connecting…',
  [ConnectionState.Connected]: 'Connected',
  [ConnectionState.Reconnecting]: 'Reconnecting…',
  [ConnectionState.SignalReconnecting]: 'Reconnecting…',
  [ConnectionState.Disconnected]: 'Not connected',
};

/**
 * The live classroom (S13-6). In Sprint 13 it connects to the room with a pass from the API and
 * shows who is there; camera and microphone are added in Sprint 14.
 */
export function LiveRoomPage({ sessionId, role }: { sessionId: string; role: Role }) {
  const session = useQuery({
    queryKey: liveKeys.detail(sessionId),
    queryFn: () => fetchLiveSession(sessionId),
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href={`/${role}/live-classes`}>
        <ArrowLeftIcon aria-hidden /> Back to live classes
      </Link>
    </Button>
  );
  if (session.isPending) return <LoadingState label="Loading the class…" />;
  if (session.isError) {
    return (
      <>
        {back}
        {session.error instanceof ApiError && session.error.status === 404 ? (
          <ErrorState
            title="Live class not found"
            description="It may belong to a class you are not in."
          />
        ) : (
          <ErrorState onRetry={() => void session.refetch()} />
        )}
      </>
    );
  }
  const data = session.data;
  return (
    <>
      {back}
      <PageHeader
        title={data.title}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {data.className} · <SessionTime session={data} />
            <PhaseBadge phase={data.phase} />
          </span>
        }
      />
      {data.actions.join ? (
        <Classroom session={data} role={role} />
      ) : (
        <NotLive session={data} onRefresh={() => void session.refetch()} />
      )}
    </>
  );
}

function NotLive({ session, onRefresh }: { session: LiveSessionDetail; onRefresh: () => void }) {
  const text = {
    upcoming: 'This class hasn’t started yet. You can join once the teacher starts it.',
    ready: 'This class hasn’t started yet. You can join once the teacher starts it.',
    live: 'This class is live, but you can’t join it.',
    ended: 'This class has ended.',
    cancelled: 'This class was cancelled.',
    missed: 'This class didn’t take place.',
  }[session.phase];
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 py-6">
        <p data-testid="room-status">{text}</p>
        {(session.phase === 'upcoming' || session.phase === 'ready') && (
          <Button variant="outline" onClick={onRefresh}>
            Check again
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function Classroom({ session, role }: { session: LiveSessionDetail; role: Role }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const roomRef = useRef<Room | null>(null);
  const [state, setState] = useState<ConnectionState>(ConnectionState.Connecting);
  const [people, setPeople] = useState<Person[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    const update = () => setPeople(peopleIn(room));
    room
      .on(RoomEvent.ConnectionStateChanged, (next) => setState(next))
      .on(RoomEvent.ParticipantConnected, update)
      .on(RoomEvent.ParticipantDisconnected, update)
      .on(RoomEvent.ParticipantMetadataChanged, update)
      .on(RoomEvent.Disconnected, (reason) => {
        setPeople([]);
        const why = goneReason(reason);
        if (why) setProblem(why);
        void queryClient.invalidateQueries({ queryKey: liveKeys.all });
      });

    (async () => {
      setProblem(null);
      try {
        const pass = await joinLiveSession(session.id);
        if (cancelled) return;
        await room.connect(pass.url, pass.token, { autoSubscribe: true });
        if (!cancelled) update();
      } catch (error) {
        if (cancelled) return;
        setState(ConnectionState.Disconnected);
        setProblem(error instanceof ApiError ? errorText(error) : 'Couldn’t connect to the class.');
      }
    })();

    return () => {
      cancelled = true;
      void room.disconnect();
      roomRef.current = null;
    };
  }, [session.id, attempt, queryClient]);

  const leave = useCallback(async () => {
    await roomRef.current?.disconnect();
    router.push(`/${role}/live-classes`);
  }, [role, router]);

  const connected = state === ConnectionState.Connected;
  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>
              <h2>Classroom</h2>
            </CardTitle>
            <CardDescription>
              <span
                className="inline-flex items-center gap-2"
                role="status"
                data-testid="room-connection"
              >
                <span
                  aria-hidden
                  className={`size-2 rounded-full ${connected ? 'bg-success' : 'bg-muted-foreground'}`}
                />
                {STATE_LABEL[state]}
              </span>
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {role === 'teacher' && (
              <EndClassButton
                session={session}
                onEnded={() => router.push('/teacher/live-classes')}
              />
            )}
            <Button variant="outline" onClick={() => void leave()}>
              Leave
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {problem && (
            <Alert variant="destructive" data-testid="room-problem">
              <AlertTitle>{problem}</AlertTitle>
              {problem === 'The connection was lost.' || problem.startsWith('Couldn’t') ? (
                <AlertDescription>
                  <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                    Try again
                  </Button>
                </AlertDescription>
              ) : null}
            </Alert>
          )}
          <p className="text-sm text-muted-foreground">
            Video and audio are coming soon. For now, this room shows who is here.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="inline-flex items-center gap-2">
              <UsersIcon aria-hidden className="size-4" /> In the room ({people.length})
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {people.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody is connected.</p>
          ) : (
            <ul className="space-y-2" data-testid="room-people">
              {people.map((p) => (
                <li key={p.identity} className="flex items-center gap-2" data-testid="room-person">
                  <span className="break-words">{p.name}</span>
                  {p.host && <Badge variant="info">Teacher</Badge>}
                  {p.me && <span className="text-sm text-muted-foreground">(you)</span>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
