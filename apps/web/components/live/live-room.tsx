'use client';

import {
  CLASSROOM_CHAT_TOPIC,
  CLASSROOM_CONTROLS_TOPIC,
  type ClassroomChatEvent,
  type ClassroomControlsEvent,
  type ClassroomMessagesResponse,
  type LiveControlsResponse,
  type LiveSessionDetail,
  type LiveStudentControls,
  WHITEBOARD_TOPIC,
} from '@dhiyora/types';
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
  toast,
} from '@dhiyora/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ConnectionState,
  DisconnectReason,
  type Participant,
  Room,
  RoomEvent,
  type RoomOptions,
  ScreenSharePresets,
  supportsAudioOutputSelection,
  Track,
  VideoPresets,
} from 'livekit-client';
import {
  ArrowLeftIcon,
  LockIcon,
  MessageSquareIcon,
  MicOffIcon,
  UsersIcon,
  Volume2Icon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { fetchControls, fetchLiveSession, joinLiveSession, liveKeys } from '@/lib/api/live';
import { applyChatEvent, canShareScreen, parseChatEvent, withChatAllowed } from '@/lib/live-chat';
import {
  applyControlsEvent,
  lockedText,
  parseControlsEvent,
  raisedHands,
  removedStudents,
} from '@/lib/live-controls';
import {
  type DeviceKind,
  type DevicePrefs,
  deviceFailure,
  type DeviceProblem,
  deviceProblem,
  loadDevicePrefs,
  orderPeople,
  saveDevicePref,
  signalLabel,
  videoQuality,
} from '@/lib/live-media';
import { parseWhiteboardEvent } from '@/lib/whiteboard';
import { errorText } from '../classes/shared';
import { ChatPanel } from './chat';
import {
  MuteEveryoneButton,
  RaiseHandButton,
  RaisedHands,
  RemovedStudents,
  StudentActions,
  useTeacherControls,
} from './controls';
import { EndClassButton } from './live-classes';
import {
  DevicePicker,
  type Devices,
  MediaButtons,
  type Person,
  RemoteAudio,
  ScreenView,
  ShareScreenButton,
  VideoTile,
} from './media';
import { PhaseBadge, SessionTime } from './shared';
import {
  ClassroomWhiteboard,
  type SubscribeWhiteboard,
  type WhiteboardRoomListener,
} from './whiteboard';

type Role = 'teacher' | 'student';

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
  const all: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()];
  return orderPeople(
    all.map((p) => {
      const me = p === room.localParticipant;
      const camera = p.getTrackPublication(Track.Source.Camera);
      const mic = p.getTrackPublication(Track.Source.Microphone);
      const screen = p.getTrackPublication(Track.Source.ScreenShare);
      const cameraOn = !!camera && !camera.isMuted;
      return {
        identity: p.identity,
        name: p.name || 'Someone',
        host: isHost(p),
        me,
        speaking: p.isSpeaking,
        signal: signalLabel(p.connectionQuality),
        cameraOn,
        micOn: !!mic && !mic.isMuted,
        video: cameraOn ? camera.videoTrack : undefined,
        audio: !me ? mic?.audioTrack : undefined,
        screen: screen && !screen.isMuted ? screen.videoTrack : undefined,
        screenAudio: !me
          ? p.getTrackPublication(Track.Source.ScreenShareAudio)?.audioTrack
          : undefined,
      };
    }),
  );
}

/** Room settings: video quality by role (D4) and the devices chosen on this browser (D5). */
function roomOptions(role: Role, prefs: DevicePrefs): RoomOptions {
  const quality = videoQuality(role);
  return {
    adaptiveStream: true,
    dynacast: true,
    videoCaptureDefaults: {
      resolution: VideoPresets[`h${quality.height}`].resolution,
      ...(prefs.videoinput && { deviceId: { ideal: prefs.videoinput } }),
    },
    audioCaptureDefaults: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(prefs.audioinput && { deviceId: { ideal: prefs.audioinput } }),
    },
    ...(prefs.audiooutput && { audioOutput: { deviceId: prefs.audiooutput } }),
    publishDefaults: {
      simulcast: true,
      videoSimulcastLayers: quality.layers.map((h) => VideoPresets[`h${h}`]),
    },
  };
}

const NO_DEVICES: Devices = { videoinput: [], audioinput: [], audiooutput: [] };

/** A student nobody has given settings yet: the defaults (D2: no screen). */
function defaultStudent(person: Person): LiveStudentControls {
  return {
    userId: person.identity,
    name: person.name,
    connected: true,
    handRaisedAt: null,
    microphoneAllowed: true,
    cameraAllowed: true,
    screenShareAllowed: false,
    chatAllowed: true,
    whiteboardAllowed: false,
    blocked: false,
  };
}

async function listDevices(): Promise<Devices> {
  const list = (kind: MediaDeviceKind) =>
    Room.getLocalDevices(kind, false).catch((): MediaDeviceInfo[] => []);
  const [videoinput, audioinput, audiooutput] = await Promise.all([
    list('videoinput'),
    list('audioinput'),
    list('audiooutput'),
  ]);
  return { videoinput, audioinput, audiooutput };
}

function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const STATE_LABEL: Record<ConnectionState, string> = {
  [ConnectionState.Connecting]: 'Connecting…',
  [ConnectionState.Connected]: 'Connected',
  [ConnectionState.Reconnecting]: 'Reconnecting…',
  [ConnectionState.SignalReconnecting]: 'Reconnecting…',
  [ConnectionState.Disconnected]: 'Not connected',
};

/**
 * The live classroom: the room pass from the API (S13-6), then video and audio (Sprint 14,
 * ADR 0017). Everyone joins with the camera and microphone off.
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
        <>
          <NotLive session={data} onRefresh={() => void session.refetch()} />
          {/* CHAT-02: the chat of a finished class can still be read. */}
          {data.phase === 'ended' && (
            <>
              {/* Sprint 17: the whiteboard of a finished class can be looked through and exported. */}
              <ClassroomWhiteboard
                sessionId={data.id}
                title={data.title}
                role={role}
                mine={null}
                live={false}
              />
              <ChatPanel sessionId={data.id} live={false} />
            </>
          )}
        </>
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
  // What the person last turned on, so "Try again" brings it back (S14-5).
  const wanted = useRef<Record<DeviceKind, boolean>>({ camera: false, microphone: false });
  const [state, setState] = useState<ConnectionState>(ConnectionState.Connecting);
  const [people, setPeople] = useState<Person[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [deviceIssue, setDeviceIssue] = useState<DeviceProblem | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [busy, setBusy] = useState<DeviceKind | null>(null);
  const [devices, setDevices] = useState<Devices>(NO_DEVICES);
  const [active, setActive] = useState<DevicePrefs>({});
  const [attempt, setAttempt] = useState(0);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [unread, setUnread] = useState(0);
  const chatRef = useRef<HTMLDivElement>(null);
  // Classroom controls (Sprint 16): raised hands, what each student may use, removals.
  const controls = useQuery({
    queryKey: liveKeys.controls(session.id),
    queryFn: () => fetchControls(session.id),
  });
  const teacherControls = useTeacherControls(session.id);
  // Read inside callbacks: what the teacher currently lets this student use.
  const mineRef = useRef<LiveControlsResponse['me']>(null);
  useEffect(() => {
    mineRef.current = controls.data?.me ?? null;
  }, [controls.data]);

  /** Chat events the API sent into the room (Sprint 15, D1), applied to the chat's query. */
  const onChat = useCallback(
    (event: ClassroomChatEvent) => {
      queryClient.setQueryData<ClassroomMessagesResponse>(liveKeys.chat(session.id), (data) =>
        data ? applyChatEvent(data, event, session.id) : data,
      );
    },
    [queryClient, session.id],
  );

  /** Controls events the API sent to this person only (Sprint 16), applied to the controls. */
  const onControls = useCallback(
    (event: ClassroomControlsEvent) => {
      if (event.type === 'muted') {
        toast.info(`The teacher turned off your ${event.source}.`);
        return;
      }
      const key = liveKeys.controls(session.id);
      const before = queryClient.getQueryData<LiveControlsResponse>(key);
      if (event.type === 'student' && event.student.handRaisedAt && before?.students) {
        const was = before.students.find((s) => s.userId === event.student.userId);
        if (!was?.handRaisedAt) toast.info(`${event.student.name} raised their hand.`);
      }
      if (event.type === 'access') {
        queryClient.setQueryData<ClassroomMessagesResponse>(liveKeys.chat(session.id), (data) =>
          data ? withChatAllowed(data, event.me.chatAllowed) : data,
        );
      }
      queryClient.setQueryData<LiveControlsResponse>(key, (data) =>
        data ? applyControlsEvent(data, event) : data,
      );
    },
    [queryClient, session.id],
  );

  /** The whiteboard (Sprint 17) listens to its events from the room through here. */
  const boardListeners = useRef(new Set<WhiteboardRoomListener>());
  const subscribeBoard = useCallback<SubscribeWhiteboard>((listener) => {
    boardListeners.current.add(listener);
    return () => boardListeners.current.delete(listener);
  }, []);

  /** New messages while the chat is off screen (phones) are counted until it is opened. */
  const countUnread = useCallback((count: number) => {
    const el = chatRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    if (box.top >= window.innerHeight || box.bottom <= 0) setUnread((n) => n + count);
  }, []);

  const refreshDevices = useCallback(async (room: Room) => {
    const list = await listDevices();
    if (roomRef.current !== room) return;
    setDevices(list);
    setActive({
      videoinput: room.getActiveDevice('videoinput'),
      audioinput: room.getActiveDevice('audioinput'),
      audiooutput: room.getActiveDevice('audiooutput'),
    });
  }, []);

  /** Turns your own camera or microphone on or off (S14-3), explaining any failure (S14-6). */
  const setDevice = useCallback(
    async (room: Room, kind: DeviceKind, on: boolean) => {
      setBusy(kind);
      setDeviceIssue(null);
      try {
        const me = room.localParticipant;
        if (kind === 'camera') await me.setCameraEnabled(on);
        else await me.setMicrophoneEnabled(on);
        // LiveKit sometimes reports a failure without throwing: check that it really started.
        const started = kind === 'camera' ? me.isCameraEnabled : me.isMicrophoneEnabled;
        if (on && !started) {
          throw (
            (kind === 'camera' ? me.lastCameraError : me.lastMicrophoneError) ??
            new Error(`The ${kind} did not start`)
          );
        }
        wanted.current[kind] = on;
        if (on) void refreshDevices(room);
      } catch (error) {
        wanted.current[kind] = false;
        if (roomRef.current !== room) return;
        // Sprint 16: LiveKit refuses a device the teacher has turned off for this student.
        const allowed =
          kind === 'camera' ? mineRef.current?.cameraAllowed : mineRef.current?.microphoneAllowed;
        setDeviceIssue(
          on && allowed === false
            ? {
                title: `The teacher has turned off your ${kind}`,
                description: 'You can use it again when the teacher allows it.',
              }
            : deviceProblem(error, kind),
        );
      } finally {
        if (roomRef.current === room) {
          setBusy(null);
          setPeople(peopleIn(room));
        }
      }
    },
    [refreshDevices],
  );

  useEffect(() => {
    let cancelled = false;
    const room = new Room(roomOptions(role, loadDevicePrefs(browserStorage())));
    roomRef.current = room;
    const update = () => {
      if (!cancelled) setPeople(peopleIn(room));
    };
    room
      .on(RoomEvent.ConnectionStateChanged, (next) => setState(next))
      .on(RoomEvent.ParticipantConnected, update)
      .on(RoomEvent.ParticipantDisconnected, update)
      .on(RoomEvent.ParticipantMetadataChanged, update)
      .on(RoomEvent.TrackPublished, update)
      .on(RoomEvent.TrackUnpublished, update)
      .on(RoomEvent.TrackSubscribed, update)
      .on(RoomEvent.TrackUnsubscribed, update)
      .on(RoomEvent.TrackMuted, update)
      .on(RoomEvent.TrackUnmuted, update)
      .on(RoomEvent.LocalTrackPublished, update)
      .on(RoomEvent.LocalTrackUnpublished, update)
      .on(RoomEvent.ActiveSpeakersChanged, update)
      .on(RoomEvent.ConnectionQualityChanged, update)
      .on(RoomEvent.ParticipantPermissionsChanged, update)
      .on(RoomEvent.Reconnected, () => {
        update();
        // Messages and controls changed while the connection was down are read again.
        void queryClient.invalidateQueries({ queryKey: liveKeys.chat(session.id) });
        void queryClient.invalidateQueries({ queryKey: liveKeys.controls(session.id) });
        for (const listener of boardListeners.current) listener.reconnected();
      })
      .on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
        // Chat, controls and the whiteboard come only from the API (the server has no participant); anything
        // else is ignored.
        if (participant || cancelled) return;
        if (topic === CLASSROOM_CHAT_TOPIC) {
          const event = parseChatEvent(payload);
          if (event) onChat(event);
        } else if (topic === CLASSROOM_CONTROLS_TOPIC) {
          const event = parseControlsEvent(payload);
          if (event) onControls(event);
        } else if (topic === WHITEBOARD_TOPIC) {
          const event = parseWhiteboardEvent(payload);
          if (event) for (const listener of boardListeners.current) listener.event(event);
        }
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio))
      // A device failing later (unplugged, taken by another app) is explained the same way.
      .on(RoomEvent.MediaDevicesError, (error, kind) => {
        if (cancelled) return;
        setDeviceIssue(
          kind === 'audiooutput'
            ? { title: 'Couldn’t use the speaker', description: 'Try another speaker.' }
            : deviceProblem(error, kind === 'videoinput' ? 'camera' : 'microphone'),
        );
        update();
      })
      .on(RoomEvent.MediaDevicesChanged, () => void refreshDevices(room))
      .on(RoomEvent.ActiveDeviceChanged, () => void refreshDevices(room))
      .on(RoomEvent.Disconnected, (reason) => {
        setPeople([]);
        setBusy(null);
        const why = goneReason(reason);
        if (why) setProblem(why);
        void queryClient.invalidateQueries({ queryKey: liveKeys.all });
      });

    (async () => {
      setProblem(null);
      setDeviceIssue(null);
      try {
        const pass = await joinLiveSession(session.id);
        if (cancelled) return;
        await room.connect(pass.url, pass.token, { autoSubscribe: true });
        if (cancelled) return;
        update();
        setAudioBlocked(!room.canPlaybackAudio);
        void refreshDevices(room);
        void queryClient.invalidateQueries({ queryKey: liveKeys.chat(session.id) });
        void queryClient.invalidateQueries({ queryKey: liveKeys.controls(session.id) });
        // Everyone joins with both off (D2); after "Try again", what was on comes back on.
        for (const kind of ['microphone', 'camera'] as const) {
          if (wanted.current[kind] && !cancelled) await setDevice(room, kind, true);
        }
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
  }, [session.id, attempt, queryClient, role, refreshDevices, setDevice, onChat, onControls]);

  /**
   * S15-1: the teacher shares a screen, window or tab (with the tab's sound if chosen). Sprint 16:
   * also a student the teacher allows (D2).
   */
  const shareScreen = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const on = !room.localParticipant.isScreenShareEnabled;
    setSharingBusy(true);
    setDeviceIssue(null);
    try {
      await room.localParticipant.setScreenShareEnabled(
        on,
        {
          audio: true,
          contentHint: 'detail',
          resolution: ScreenSharePresets.h1080fps15.resolution,
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'include',
        },
        { videoEncoding: ScreenSharePresets.h1080fps15.encoding },
      );
    } catch (error) {
      // Closing the browser's picker without choosing is not a problem worth a message.
      if (deviceFailure(error) !== 'PermissionDenied' && roomRef.current === room) {
        setDeviceIssue({
          title: 'Couldn’t share your screen',
          description: 'Try again, or choose another window or tab.',
        });
      }
    } finally {
      if (roomRef.current === room) {
        setSharingBusy(false);
        setPeople(peopleIn(room));
      }
    }
  }, []);

  const toggle = useCallback(
    (kind: DeviceKind) => {
      const room = roomRef.current;
      if (!room) return;
      const on =
        kind === 'camera'
          ? room.localParticipant.isCameraEnabled
          : room.localParticipant.isMicrophoneEnabled;
      void setDevice(room, kind, !on);
    },
    [setDevice],
  );

  const choose = useCallback(async (kind: keyof DevicePrefs, deviceId: string) => {
    const room = roomRef.current;
    if (!room) return;
    saveDevicePref(browserStorage(), kind, deviceId);
    setActive((a) => ({ ...a, [kind]: deviceId }));
    setDeviceIssue(null);
    try {
      await room.switchActiveDevice(kind, deviceId);
    } catch (error) {
      setDeviceIssue(
        kind === 'audiooutput'
          ? { title: 'Couldn’t switch the speaker', description: 'Try another speaker.' }
          : deviceProblem(error, kind === 'videoinput' ? 'camera' : 'microphone'),
      );
    }
  }, []);

  const startAudio = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    await room.startAudio().catch(() => undefined);
    setAudioBlocked(!room.canPlaybackAudio);
  }, []);

  const leave = useCallback(async () => {
    await roomRef.current?.disconnect();
    router.push(`/${role}/live-classes`);
  }, [role, router]);

  const connected = state === ConnectionState.Connected;
  const reconnecting =
    state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting;
  const me = people.find((p) => p.me);
  const sharer = people.find((p) => p.screen);
  const mine = controls.data?.me ?? null;
  const students = controls.data?.students ?? null;
  const teaching = role === 'teacher' && controls.data?.canControl === true;
  const hands = raisedHands(students);
  const locked = lockedText(mine);
  const mayShare = role === 'teacher' || mine?.screenShareAllowed === true;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <div className="min-w-0 space-y-4">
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
                    className={`size-2 rounded-full ${
                      connected ? 'bg-success' : reconnecting ? 'bg-warning' : 'bg-muted-foreground'
                    }`}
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
            {reconnecting && (
              <Alert data-testid="room-reconnecting">
                <AlertTitle>Your connection dropped. Reconnecting…</AlertTitle>
                <AlertDescription>
                  Stay on this page: your camera and microphone come back when you reconnect.
                </AlertDescription>
              </Alert>
            )}
            {audioBlocked && connected && (
              <Alert data-testid="room-audio-blocked">
                <AlertTitle>Your browser is waiting before playing sound</AlertTitle>
                <AlertDescription>
                  <Button size="sm" onClick={() => void startAudio()}>
                    <Volume2Icon aria-hidden /> Start audio
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {deviceIssue && (
              <Alert variant="destructive" data-testid="device-problem">
                <AlertTitle>{deviceIssue.title}</AlertTitle>
                <AlertDescription>{deviceIssue.description}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <MediaButtons
                cameraOn={!!me?.cameraOn}
                micOn={!!me?.micOn}
                busy={busy}
                disabled={!connected}
                onToggle={toggle}
              />
              {role === 'student' && (
                <RaiseHandButton
                  sessionId={session.id}
                  raised={!!mine?.handRaisedAt}
                  disabled={!connected || !controls.data}
                />
              )}
              {mayShare &&
                (canShareScreen() ? (
                  <ShareScreenButton
                    sharing={!!me?.screen}
                    busy={sharingBusy}
                    disabled={!connected}
                    onToggle={() => void shareScreen()}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">Screen sharing needs a computer.</p>
                ))}
              <Button
                variant="outline"
                className="lg:hidden"
                onClick={() => {
                  setUnread(0);
                  chatRef.current?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                <MessageSquareIcon aria-hidden /> Chat
                {unread > 0 && (
                  <Badge variant="info" data-testid="chat-unread">
                    {unread} new
                  </Badge>
                )}
              </Button>
            </div>
            {locked && connected && (
              <p
                className="inline-flex items-center gap-2 text-sm text-muted-foreground"
                data-testid="controls-locked"
              >
                <LockIcon aria-hidden className="size-4" /> {locked}
              </p>
            )}
            {teaching && <RaisedHands hands={hands} controls={teacherControls} />}
            <ClassroomWhiteboard
              sessionId={session.id}
              title={session.title}
              role={role}
              mine={mine}
              live
              subscribe={subscribeBoard}
            />
            {sharer?.screen && <ScreenView person={{ ...sharer, screen: sharer.screen }} />}
            {people.length > 0 && (
              <div
                className={
                  sharer
                    ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4'
                    : 'grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3'
                }
                data-testid="video-grid"
              >
                {people.map((p) => (
                  <VideoTile key={p.identity} person={p} />
                ))}
              </div>
            )}
            {people.map((p) => (p.audio ? <RemoteAudio key={p.identity} track={p.audio} /> : null))}
            {people.map((p) =>
              p.screenAudio ? (
                <RemoteAudio key={`${p.identity}-screen`} track={p.screenAudio} />
              ) : null,
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Your devices</h2>
            </CardTitle>
            <CardDescription>Your choice is remembered on this browser only.</CardDescription>
          </CardHeader>
          <CardContent>
            <DevicePicker
              devices={devices}
              active={active}
              canChooseSpeaker={supportsAudioOutputSelection()}
              onChoose={(kind, id) => void choose(kind, id)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>
              <h2 className="inline-flex items-center gap-2">
                <UsersIcon aria-hidden className="size-4" /> In the room ({people.length})
              </h2>
            </CardTitle>
            {teaching && <MuteEveryoneButton controls={teacherControls} disabled={!connected} />}
          </CardHeader>
          <CardContent>
            {people.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nobody is connected.</p>
            ) : (
              <ul className="space-y-2" data-testid="room-people">
                {people.map((p) => (
                  <li
                    key={p.identity}
                    className="flex items-center gap-2"
                    data-testid="room-person"
                  >
                    <span className="break-words">{p.name}</span>
                    {p.host && <Badge variant="info">Teacher</Badge>}
                    {p.me && <span className="text-sm text-muted-foreground">(you)</span>}
                    {!p.micOn && (
                      <MicOffIcon
                        role="img"
                        aria-label="Microphone off"
                        className="size-4 text-muted-foreground"
                      />
                    )}
                    {teaching && !p.me && !p.host && (
                      <StudentActions
                        student={
                          students?.find((s) => s.userId === p.identity) ?? defaultStudent(p)
                        }
                        micOn={p.micOn}
                        cameraOn={p.cameraOn}
                        controls={teacherControls}
                        disabled={!connected}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {teaching && (
              <RemovedStudents students={removedStudents(students)} controls={teacherControls} />
            )}
          </CardContent>
        </Card>
      </div>
      <div ref={chatRef} className="lg:sticky lg:top-4">
        <ChatPanel sessionId={session.id} live onNewMessages={countUnread} />
      </div>
    </div>
  );
}
