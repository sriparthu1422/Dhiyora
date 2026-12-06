/**
 * Plain helpers for video and audio in live classes (Sprint 14, ADR 0017). Kept free of
 * `livekit-client` so they can be unit-tested without a browser.
 */

export type DeviceKind = 'camera' | 'microphone';

/** What went wrong turning a camera or microphone on, in words a teacher or student can act on. */
export interface DeviceProblem {
  title: string;
  description: string;
}

/** The browser's error name, grouped the same way as LiveKit's `MediaDeviceFailure`. */
export function deviceFailure(
  error: unknown,
): 'PermissionDenied' | 'NotFound' | 'DeviceInUse' | 'Other' {
  const name =
    error && typeof error === 'object' && 'name' in error ? String(error.name) : undefined;
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'PermissionDenied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'NotFound';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'DeviceInUse';
    default:
      return 'Other';
  }
}

export function deviceProblem(error: unknown, device: DeviceKind): DeviceProblem {
  switch (deviceFailure(error)) {
    case 'PermissionDenied':
      return {
        title: `Your browser blocked the ${device}`,
        description: `Allow this site to use your ${device} in the browser’s site settings (the icon next to the web address), then try again.`,
      };
    case 'NotFound':
      return {
        title: `No ${device} found`,
        description: `Connect a ${device}, or check that it is switched on, then try again.`,
      };
    case 'DeviceInUse':
      return {
        title: `Your ${device} is being used by another app`,
        description: `Close the other app (for example, another video call), then try again.`,
      };
    default:
      return {
        title: `Couldn’t turn on your ${device}`,
        description: `Try again, or choose another ${device}.`,
      };
  }
}

/** LiveKit's connection quality (`excellent`, `good`, `poor`, `lost`, `unknown`) as a label. */
export function signalLabel(quality: string): 'Good' | 'Fair' | 'Poor' | 'Lost' | null {
  switch (quality) {
    case 'excellent':
      return 'Good';
    case 'good':
      return 'Fair';
    case 'poor':
      return 'Poor';
    case 'lost':
      return 'Lost';
    default:
      return null;
  }
}

/** The teacher first, then everyone else by name. */
export function orderPeople<T extends { host: boolean; name: string }>(people: T[]): T[] {
  return [...people].sort((a, b) =>
    a.host !== b.host ? (a.host ? -1 : 1) : a.name.localeCompare(b.name),
  );
}

/** Up to two initials, shown on a tile when the camera is off. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]!.charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : '';
  return (first + last).toUpperCase();
}

/** The devices chosen on this browser (ADR 0017, D5). Never sent to the server. */
export interface DevicePrefs {
  videoinput?: string;
  audioinput?: string;
  audiooutput?: string;
}

const PREFS_KEY = 'dhiyora.live.devices';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadDevicePrefs(store: Store | undefined): DevicePrefs {
  try {
    const raw = store?.getItem(PREFS_KEY);
    if (!raw) return {};
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return {};
    const prefs: DevicePrefs = {};
    for (const kind of ['videoinput', 'audioinput', 'audiooutput'] as const) {
      const id = (value as Record<string, unknown>)[kind];
      if (typeof id === 'string' && id.length > 0 && id.length <= 512) prefs[kind] = id;
    }
    return prefs;
  } catch {
    return {};
  }
}

export function saveDevicePref(
  store: Store | undefined,
  kind: keyof DevicePrefs,
  deviceId: string,
): void {
  try {
    store?.setItem(PREFS_KEY, JSON.stringify({ ...loadDevicePrefs(store), [kind]: deviceId }));
  } catch {
    // Storage full or blocked (private browsing): the choice simply isn't remembered.
  }
}

/**
 * Video quality by role (ADR 0017, D4): the teacher up to 720p, students up to 360p. Each video is
 * also sent in smaller copies (simulcast) so a slow connection receives a smaller one.
 */
export function videoQuality(role: 'teacher' | 'student'): {
  height: 720 | 360;
  layers: (180 | 360)[];
} {
  return role === 'teacher' ? { height: 720, layers: [180, 360] } : { height: 360, layers: [180] };
}
