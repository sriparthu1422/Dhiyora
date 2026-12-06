'use client';

import type {
  LiveControlsResponse,
  LiveMuteSource,
  LiveStudentAccess,
  LiveStudentControls,
} from '@dhiyora/types';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from '@dhiyora/ui';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  HandIcon,
  MicOffIcon,
  MoreHorizontalIcon,
  UserCheckIcon,
  UserXIcon,
  VideoOffIcon,
} from 'lucide-react';
import {
  liveKeys,
  lowerStudentHand,
  muteEveryone,
  muteStudent,
  raiseHand,
  removeStudent,
  setStudentAccess,
} from '@/lib/api/live';
import { withStudent } from '@/lib/live-controls';
import { errorText } from '../classes/shared';

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function keepStudent(queryClient: QueryClient, sessionId: string, student: LiveStudentControls) {
  queryClient.setQueryData<LiveControlsResponse>(liveKeys.controls(sessionId), (data) =>
    data ? withStudent(data, student) : data,
  );
}

/**
 * The teacher's classroom controls (Sprint 16, ADR 0019). Every action goes to the API, which
 * checks it and has LiveKit enforce it; the page only shows the result.
 */
export function useTeacherControls(sessionId: string) {
  const queryClient = useQueryClient();
  const onError = (error: unknown) => toast.error(errorText(error));
  const keep = (student: LiveStudentControls) => keepStudent(queryClient, sessionId, student);

  const mute = useMutation({
    mutationFn: ({ userId, source }: { userId: string; source: LiveMuteSource; name: string }) =>
      muteStudent(sessionId, userId, source),
    onSuccess: (_void, { source, name }) =>
      toast.success(
        source === 'microphone' ? `${name}’s microphone is off.` : `${name}’s camera is off.`,
      ),
    onError,
  });
  const muteAll = useMutation({
    mutationFn: () => muteEveryone(sessionId),
    onSuccess: ({ muted }) =>
      toast.success(
        muted === 0
          ? 'No student had their microphone on.'
          : `Turned off ${muted} ${muted === 1 ? 'microphone' : 'microphones'}.`,
      ),
    onError,
  });
  const access = useMutation({
    mutationFn: ({ userId, changes }: { userId: string; changes: Partial<LiveStudentAccess> }) =>
      setStudentAccess(sessionId, userId, changes),
    onSuccess: keep,
    onError,
  });
  const lower = useMutation({
    mutationFn: (userId: string) => lowerStudentHand(sessionId, userId),
    onSuccess: keep,
    onError,
  });
  const remove = useMutation({
    mutationFn: ({ userId, action }: { userId: string; action: 'remove' | 'readmit' }) =>
      removeStudent(sessionId, userId, action),
    onSuccess: (student, { action }) => {
      keep(student);
      toast.success(
        action === 'remove'
          ? `${student.name} was removed from this class.`
          : `${student.name} can join again.`,
      );
    },
    onError,
  });
  return { mute, muteAll, access, lower, remove };
}

export type TeacherControls = ReturnType<typeof useTeacherControls>;

/** The student's Raise hand button (LIVE-08). */
export function RaiseHandButton({
  sessionId,
  raised,
  disabled,
}: {
  sessionId: string;
  raised: boolean;
  disabled: boolean;
}) {
  const queryClient = useQueryClient();
  const hand = useMutation({
    mutationFn: (next: boolean) => raiseHand(sessionId, next),
    onSuccess: (me) =>
      queryClient.setQueryData<LiveControlsResponse>(liveKeys.controls(sessionId), (data) =>
        data ? { ...data, me } : data,
      ),
    onError: (error) => toast.error(errorText(error)),
  });
  return (
    <Button
      variant={raised ? 'default' : 'outline'}
      aria-pressed={raised}
      disabled={disabled || hand.isPending}
      onClick={() => hand.mutate(!raised)}
    >
      <HandIcon aria-hidden />
      {raised ? 'Lower hand' : 'Raise hand'}
    </Button>
  );
}

/** Raised hands, first raised first, for the teacher. */
export function RaisedHands({
  hands,
  controls,
}: {
  hands: LiveStudentControls[];
  controls: TeacherControls;
}) {
  if (hands.length === 0) return null;
  return (
    <section
      aria-label="Raised hands"
      className="rounded-lg bg-warning-muted p-3 text-warning-muted-foreground"
      data-testid="raised-hands"
    >
      <h3 className="mb-2 inline-flex items-center gap-2 text-sm font-medium">
        <HandIcon aria-hidden className="size-4" /> Raised hands ({hands.length})
      </h3>
      <ol className="space-y-1.5">
        {hands.map((s) => (
          <li key={s.userId} className="flex items-center gap-2 text-sm" data-testid="raised-hand">
            <span className="min-w-0 break-words">{s.name}</span>
            <time className="text-xs" dateTime={s.handRaisedAt!}>
              {timeFormat.format(new Date(s.handRaisedAt!))}
            </time>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              disabled={controls.lower.isPending}
              onClick={() => controls.lower.mutate(s.userId)}
            >
              Lower
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** "Mute everyone": every student's microphone off. */
export function MuteEveryoneButton({
  controls,
  disabled,
}: {
  controls: TeacherControls;
  disabled: boolean;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled || controls.muteAll.isPending}
      onClick={() => controls.muteAll.mutate()}
    >
      <MicOffIcon aria-hidden /> Mute everyone
    </Button>
  );
}

const SWITCHES: { key: keyof LiveStudentAccess; label: string }[] = [
  { key: 'microphoneAllowed', label: 'Can use microphone' },
  { key: 'cameraAllowed', label: 'Can use camera' },
  { key: 'screenShareAllowed', label: 'Can share screen' },
  { key: 'chatAllowed', label: 'Can write in chat' },
  { key: 'whiteboardAllowed', label: 'Can draw on the whiteboard' },
];

/** The teacher's buttons and menu for one student in the room. */
export function StudentActions({
  student,
  micOn,
  cameraOn,
  controls,
  disabled,
}: {
  student: LiveStudentControls;
  micOn: boolean;
  cameraOn: boolean;
  controls: TeacherControls;
  disabled: boolean;
}) {
  const { name, userId } = student;
  const busy = disabled || controls.access.isPending || controls.remove.isPending;
  return (
    <span className="ml-auto inline-flex items-center gap-1">
      {student.handRaisedAt && (
        <HandIcon role="img" aria-label="Hand raised" className="size-4 text-warning" />
      )}
      {!student.microphoneAllowed && <Badge variant="secondary">Microphone off</Badge>}
      {micOn && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Mute ${name}`}
          disabled={disabled || controls.mute.isPending}
          onClick={() => controls.mute.mutate({ userId, source: 'microphone', name })}
        >
          <MicOffIcon aria-hidden />
        </Button>
      )}
      {cameraOn && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Turn off ${name}’s camera`}
          disabled={disabled || controls.mute.isPending}
          onClick={() => controls.mute.mutate({ userId, source: 'camera', name })}
        >
          <VideoOffIcon aria-hidden />
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Controls for ${name}`}
            disabled={disabled}
          >
            <MoreHorizontalIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{name}</DropdownMenuLabel>
          {SWITCHES.map(({ key, label }) => (
            <DropdownMenuCheckboxItem
              key={key}
              checked={student[key]}
              disabled={busy}
              onCheckedChange={(checked) =>
                controls.access.mutate({ userId, changes: { [key]: checked === true } })
              }
            >
              {label}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={busy}
            onSelect={() => controls.remove.mutate({ userId, action: 'remove' })}
          >
            <UserXIcon aria-hidden /> Remove from this class
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

/** Students the teacher removed from this session, with "Let back in" (D3). */
export function RemovedStudents({
  students,
  controls,
}: {
  students: LiveStudentControls[];
  controls: TeacherControls;
}) {
  if (students.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="removed-students">
      <h3 className="text-sm font-medium">Removed from this class</h3>
      <ul className="space-y-1.5">
        {students.map((s) => (
          <li
            key={s.userId}
            className="flex items-center gap-2 text-sm"
            data-testid="removed-student"
          >
            <span className="min-w-0 break-words">{s.name}</span>
            <Button
              variant="outline"
              size="sm"
              className="ml-auto"
              disabled={controls.remove.isPending}
              onClick={() => controls.remove.mutate({ userId: s.userId, action: 'readmit' })}
            >
              <UserCheckIcon aria-hidden /> Let back in
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
