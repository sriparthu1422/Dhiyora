'use client';

import {
  Badge,
  Button,
  cn,
  Field,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@dhiyora/ui';
import type { AudioTrack, VideoTrack } from 'livekit-client';
import {
  MonitorUpIcon,
  MonitorXIcon,
  MicIcon,
  MicOffIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon,
  SignalZeroIcon,
  VideoIcon,
  VideoOffIcon,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { type DevicePrefs, initials, type signalLabel } from '@/lib/live-media';

/** One person in the room, as the classroom shows them (Sprint 14). */
export interface Person {
  identity: string;
  name: string;
  host: boolean;
  me: boolean;
  speaking: boolean;
  signal: ReturnType<typeof signalLabel>;
  cameraOn: boolean;
  micOn: boolean;
  /** Their camera, when it is on (and, for others, received). */
  video?: VideoTrack;
  /** Their microphone, for other people only: your own is never played back to you. */
  audio?: AudioTrack;
  /** The screen they are sharing (Sprint 15: the teacher only). */
  screen?: VideoTrack;
  /** The sound of a shared tab, for other people only. */
  screenAudio?: AudioTrack;
}

export type Devices = Record<keyof DevicePrefs, MediaDeviceInfo[]>;

const SIGNAL_ICON = {
  Good: SignalHighIcon,
  Fair: SignalMediumIcon,
  Poor: SignalLowIcon,
  Lost: SignalZeroIcon,
} as const;

/** A person's tile: their video, or their initials when the camera is off. */
export function VideoTile({ person }: { person: Person }) {
  const ref = useRef<HTMLVideoElement>(null);
  const track = person.video;
  useEffect(() => {
    const el = ref.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  const Signal = person.signal ? SIGNAL_ICON[person.signal] : null;
  return (
    <div
      data-testid="video-tile"
      data-identity={person.identity}
      data-camera={person.cameraOn ? 'on' : 'off'}
      data-microphone={person.micOn ? 'on' : 'off'}
      className={cn(
        'relative aspect-video overflow-hidden rounded-lg bg-muted',
        person.speaking && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
      )}
    >
      {track ? (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted
          data-testid="tile-video"
          aria-label={person.me ? 'Your camera' : `${person.name}’s camera`}
          // Your own picture is mirrored, like a mirror; everyone else sees it the right way round.
          className={cn('size-full object-cover', person.me && '-scale-x-100')}
        />
      ) : (
        <div className="flex size-full items-center justify-center">
          <span
            aria-hidden
            className="flex size-14 items-center justify-center rounded-full bg-primary/15 text-lg font-semibold text-primary sm:size-16 sm:text-xl"
          >
            {initials(person.name)}
          </span>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/75 to-transparent px-2 pt-4 pb-1.5 text-sm text-white">
        <span className="min-w-0 truncate">
          {person.name}
          {person.me && ' (you)'}
        </span>
        {person.host && <Badge variant="info">Teacher</Badge>}
        {!person.micOn && (
          <MicOffIcon
            role="img"
            aria-label="Microphone off"
            data-testid="tile-mic-off"
            className="size-4 shrink-0"
          />
        )}
        {person.speaking && <span className="sr-only">Speaking</span>}
        {Signal && (
          <span
            className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs"
            data-testid="tile-signal"
            title={`Connection: ${person.signal}`}
          >
            <Signal aria-hidden className="size-3.5" />
            <span className="sr-only sm:not-sr-only">{person.signal}</span>
          </span>
        )}
      </div>
    </div>
  );
}

/** Plays another person's microphone. Hidden: the tile shows who it is. */
export function RemoteAudio({ track }: { track: AudioTrack }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <audio ref={ref} autoPlay hidden />;
}

/** Your own camera and microphone (S14-3). The pressed state says whether it is on. */
export function MediaButtons({
  cameraOn,
  micOn,
  busy,
  disabled,
  onToggle,
}: {
  cameraOn: boolean;
  micOn: boolean;
  busy: 'camera' | 'microphone' | null;
  disabled: boolean;
  onToggle: (kind: 'camera' | 'microphone') => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Your camera and microphone">
      <Button
        variant={micOn ? 'default' : 'outline'}
        aria-pressed={micOn}
        disabled={disabled || busy !== null}
        onClick={() => onToggle('microphone')}
      >
        {micOn ? <MicIcon aria-hidden /> : <MicOffIcon aria-hidden />}
        Microphone
      </Button>
      <Button
        variant={cameraOn ? 'default' : 'outline'}
        aria-pressed={cameraOn}
        disabled={disabled || busy !== null}
        onClick={() => onToggle('camera')}
      >
        {cameraOn ? <VideoIcon aria-hidden /> : <VideoOffIcon aria-hidden />}
        Camera
      </Button>
    </div>
  );
}

const PICKERS: { kind: keyof DevicePrefs; label: string; noun: string }[] = [
  { kind: 'videoinput', label: 'Camera', noun: 'camera' },
  { kind: 'audioinput', label: 'Microphone', noun: 'microphone' },
  { kind: 'audiooutput', label: 'Speaker', noun: 'speaker' },
];

/** Choosing the camera, microphone and speaker (S14-4). */
export function DevicePicker({
  devices,
  active,
  canChooseSpeaker,
  onChoose,
}: {
  devices: Devices;
  active: DevicePrefs;
  canChooseSpeaker: boolean;
  onChoose: (kind: keyof DevicePrefs, deviceId: string) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {PICKERS.map(({ kind, label, noun }) => {
        const id = `device-${kind}`;
        // Before the browser is allowed to use a device, its ID and name are hidden.
        const list = devices[kind].filter((d) => d.deviceId !== '');
        let body: React.ReactNode;
        if (kind === 'audiooutput' && !canChooseSpeaker) {
          body = (
            <p className="text-sm text-muted-foreground">This browser uses your system speaker.</p>
          );
        } else if (list.length === 0) {
          body = (
            <p className="text-sm text-muted-foreground">
              {kind === 'audiooutput'
                ? 'Turn on your microphone to choose a speaker.'
                : `Turn on your ${noun} to choose one.`}
            </p>
          );
        } else {
          const current = list.some((d) => d.deviceId === active[kind])
            ? active[kind]
            : list[0]!.deviceId;
          body = (
            <Select value={current} onValueChange={(value) => onChoose(kind, value)}>
              <SelectTrigger id={id} className="w-full" data-testid={`device-${noun}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {list.map((d, i) => (
                  <SelectItem key={d.deviceId} value={d.deviceId}>
                    {d.label || `${label} ${i + 1}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        }
        return (
          <Field key={kind}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            {body}
          </Field>
        );
      })}
    </div>
  );
}

/** A shared screen, large (S15-1). Letterboxed so nothing on it is cut off. */
export function ScreenView({ person }: { person: Person & { screen: VideoTrack } }) {
  const ref = useRef<HTMLVideoElement>(null);
  const track = person.screen;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  const label = person.me
    ? 'You are sharing your screen'
    : `${person.name} is sharing their screen`;
  return (
    <figure className="space-y-1.5" data-testid="screen-share" data-identity={person.identity}>
      <div className="overflow-hidden rounded-lg bg-black">
        <video
          ref={ref}
          autoPlay
          playsInline
          muted
          aria-label={label}
          data-testid="screen-video"
          className="aspect-video w-full object-contain"
        />
      </div>
      <figcaption className="text-sm text-muted-foreground">{label}</figcaption>
    </figure>
  );
}

/** The teacher's Share screen button (S15-1, D5). */
export function ShareScreenButton({
  sharing,
  busy,
  disabled,
  onToggle,
}: {
  sharing: boolean;
  busy: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      variant={sharing ? 'default' : 'outline'}
      aria-pressed={sharing}
      disabled={disabled || busy}
      onClick={onToggle}
    >
      {sharing ? <MonitorXIcon aria-hidden /> : <MonitorUpIcon aria-hidden />}
      {sharing ? 'Stop sharing' : 'Share screen'}
    </Button>
  );
}
