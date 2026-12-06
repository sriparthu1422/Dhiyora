import { describe, expect, it } from 'vitest';
import {
  deviceFailure,
  deviceProblem,
  initials,
  loadDevicePrefs,
  orderPeople,
  saveDevicePref,
  signalLabel,
  videoQuality,
} from './live-media';

const domError = (name: string) => Object.assign(new Error('x'), { name });

function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('live media helpers (Sprint 14)', () => {
  it('groups browser errors like LiveKit does', () => {
    expect(deviceFailure(domError('NotAllowedError'))).toBe('PermissionDenied');
    expect(deviceFailure(domError('SecurityError'))).toBe('PermissionDenied');
    expect(deviceFailure(domError('NotFoundError'))).toBe('NotFound');
    expect(deviceFailure(domError('OverconstrainedError'))).toBe('NotFound');
    expect(deviceFailure(domError('NotReadableError'))).toBe('DeviceInUse');
    expect(deviceFailure(domError('TypeError'))).toBe('Other');
    expect(deviceFailure('boom')).toBe('Other');
    expect(deviceFailure(undefined)).toBe('Other');
  });

  it('explains each device problem for the right device', () => {
    expect(deviceProblem(domError('NotAllowedError'), 'camera').title).toBe(
      'Your browser blocked the camera',
    );
    expect(deviceProblem(domError('NotAllowedError'), 'microphone').description).toContain(
      'site settings',
    );
    expect(deviceProblem(domError('NotFoundError'), 'microphone').title).toBe(
      'No microphone found',
    );
    expect(deviceProblem(domError('NotReadableError'), 'camera').title).toBe(
      'Your camera is being used by another app',
    );
    expect(deviceProblem(new Error('?'), 'camera').title).toBe('Couldn’t turn on your camera');
  });

  it('labels signal strength', () => {
    expect(signalLabel('excellent')).toBe('Good');
    expect(signalLabel('good')).toBe('Fair');
    expect(signalLabel('poor')).toBe('Poor');
    expect(signalLabel('lost')).toBe('Lost');
    expect(signalLabel('unknown')).toBeNull();
  });

  it('puts the teacher first, then everyone by name', () => {
    const order = orderPeople([
      { name: 'Zara', host: false },
      { name: 'Ms Rao', host: true },
      { name: 'Arun', host: false },
    ]).map((p) => p.name);
    expect(order).toEqual(['Ms Rao', 'Arun', 'Zara']);
  });

  it('makes initials for a tile without video', () => {
    expect(initials('Asha Devi Kumar')).toBe('AK');
    expect(initials('  arun ')).toBe('A');
    expect(initials('')).toBe('?');
  });

  it('remembers chosen devices on this browser only, ignoring bad stored values', () => {
    const store = memoryStore();
    expect(loadDevicePrefs(store)).toEqual({});
    saveDevicePref(store, 'videoinput', 'cam-1');
    saveDevicePref(store, 'audiooutput', 'spk-2');
    expect(loadDevicePrefs(store)).toEqual({ videoinput: 'cam-1', audiooutput: 'spk-2' });

    store.data.set('dhiyora.live.devices', '{not json');
    expect(loadDevicePrefs(store)).toEqual({});
    store.data.set('dhiyora.live.devices', JSON.stringify({ videoinput: 7, audioinput: 'mic' }));
    expect(loadDevicePrefs(store)).toEqual({ audioinput: 'mic' });
    expect(loadDevicePrefs(undefined)).toEqual({});
  });

  it('sends teacher video up to 720p and student video up to 360p', () => {
    expect(videoQuality('teacher')).toEqual({ height: 720, layers: [180, 360] });
    expect(videoQuality('student')).toEqual({ height: 360, layers: [180] });
  });
});
