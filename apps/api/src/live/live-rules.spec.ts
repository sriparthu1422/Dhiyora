import { TrackSource } from 'livekit-server-sdk';
import { describe, expect, it } from 'vitest';
import { publishRights, roomGrant, roomNameFor } from './live-grants.js';
import {
  actionsFor,
  LIVE_MESSAGES,
  phaseOf,
  scheduleRefusal,
  secondsBetween,
  startOpensAt,
  startRefusal,
} from './live-rules.js';

const at = (iso: string) => new Date(iso);
const session = (status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED' = 'SCHEDULED') => ({
  status,
  scheduledStartAt: at('2026-12-10T10:00:00Z'),
  scheduledEndAt: at('2026-12-10T11:00:00Z'),
});

describe('phaseOf', () => {
  it.each([
    ['2026-12-10T09:44:59Z', 'upcoming'],
    ['2026-12-10T09:45:00Z', 'ready'],
    ['2026-12-10T10:59:59Z', 'ready'],
    ['2026-12-10T11:00:01Z', 'missed'],
  ])('a scheduled class at %s is %s', (now, phase) => {
    expect(phaseOf(session(), at(now))).toBe(phase);
  });

  it('follows the stored status otherwise', () => {
    const now = at('2026-12-10T10:00:00Z');
    expect(phaseOf(session('LIVE'), now)).toBe('live');
    expect(phaseOf(session('ENDED'), now)).toBe('ended');
    expect(phaseOf(session('CANCELLED'), now)).toBe('cancelled');
  });
});

describe('scheduleRefusal (S13-D3: no past scheduling)', () => {
  const now = at('2026-12-10T10:00:00Z');
  it('accepts now and later', () => {
    expect(scheduleRefusal(now, now)).toBeNull();
    expect(scheduleRefusal(at('2026-12-11T10:00:00Z'), now)).toBeNull();
  });
  it('allows a minute for filling in the form', () => {
    expect(scheduleRefusal(at('2026-12-10T09:59:01Z'), now)).toBeNull();
  });
  it('refuses the past', () => {
    expect(scheduleRefusal(at('2026-12-10T09:58:59Z'), now)).toBe(LIVE_MESSAGES.pastStart);
  });
});

describe('startRefusal (S13-D3: start up to 15 minutes early)', () => {
  it('opens 15 minutes before the start', () => {
    expect(startOpensAt(session()).toISOString()).toBe('2026-12-10T09:45:00.000Z');
    expect(startRefusal(session(), at('2026-12-10T09:44:59Z'))).toMatch(/15 minutes/);
    expect(startRefusal(session(), at('2026-12-10T09:45:00Z'))).toBeNull();
  });
  it('closes at the scheduled end', () => {
    expect(startRefusal(session(), at('2026-12-10T11:00:01Z'))).toBe(LIVE_MESSAGES.timePassed);
  });
  it('refuses ended and cancelled classes; a live class is fine', () => {
    const now = at('2026-12-10T10:00:00Z');
    expect(startRefusal(session('ENDED'), now)).toBe(LIVE_MESSAGES.ended);
    expect(startRefusal(session('CANCELLED'), now)).toBe(LIVE_MESSAGES.cancelled);
    expect(startRefusal(session('LIVE'), now)).toBeNull();
  });
});

describe('actionsFor (S13-D4)', () => {
  const ready = at('2026-12-10T09:50:00Z');
  it('lets the teacher edit, cancel and start a scheduled class in its window', () => {
    expect(actionsFor('host', session(), ready, false)).toEqual({
      edit: true,
      cancel: true,
      start: true,
      end: false,
      join: false,
    });
    expect(actionsFor('host', session(), at('2026-12-09T09:00:00Z'), false).start).toBe(false);
  });
  it('lets the teacher end and join a live class', () => {
    expect(actionsFor('host', session('LIVE'), ready, false)).toMatchObject({
      end: true,
      join: true,
      edit: false,
      cancel: false,
    });
  });
  it('lets students only join, and only while live', () => {
    expect(actionsFor('student', session(), ready, false)).toEqual({
      edit: false,
      cancel: false,
      start: false,
      end: false,
      join: false,
    });
    expect(actionsFor('student', session('LIVE'), ready, false).join).toBe(true);
    expect(actionsFor('student', session('LIVE'), ready, true).join).toBe(false);
  });
  it('gives school administrators no actions (view only)', () => {
    expect(Object.values(actionsFor('administer', session('LIVE'), ready, false))).not.toContain(
      true,
    );
  });
  it('blocks changes to scheduled classes of an archived class', () => {
    expect(actionsFor('host', session(), ready, true)).toMatchObject({
      edit: false,
      cancel: false,
      start: false,
    });
  });
});

describe('roomGrant (S13-4: least privilege)', () => {
  it('limits a student to joining one room with camera and microphone', () => {
    const grant = roomGrant('dhiyora-abc', 'STUDENT');
    expect(grant).toMatchObject({
      room: 'dhiyora-abc',
      roomJoin: true,
      roomCreate: false,
      roomAdmin: false,
      roomList: false,
      roomRecord: false,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
    expect(grant.canPublishSources).toEqual([TrackSource.CAMERA, TrackSource.MICROPHONE]);
  });
  it('lets the teacher share the screen and send data, but not administer the room', () => {
    const grant = roomGrant('dhiyora-abc', 'HOST');
    expect(grant.canPublishSources).toContain(TrackSource.SCREEN_SHARE);
    expect(grant).toMatchObject({ canPublishData: true, roomAdmin: false, roomCreate: false });
  });
  it('gives a student only what the teacher allows (Sprint 16)', () => {
    const noMic = roomGrant('dhiyora-abc', 'STUDENT', {
      microphone: false,
      camera: true,
      screenShare: false,
    });
    expect(noMic).toMatchObject({ canPublish: true, canPublishSources: [TrackSource.CAMERA] });
    const sharing = roomGrant('dhiyora-abc', 'STUDENT', {
      microphone: true,
      camera: false,
      screenShare: true,
    });
    expect(sharing.canPublishSources).toEqual([
      TrackSource.MICROPHONE,
      TrackSource.SCREEN_SHARE,
      TrackSource.SCREEN_SHARE_AUDIO,
    ]);
    expect(sharing.canPublishData).toBe(false);
  });
  it('never sends an empty source list, which LiveKit would read as "everything"', () => {
    const nothing = publishRights('STUDENT', {
      microphone: false,
      camera: false,
      screenShare: false,
    });
    expect(nothing.canPublish).toBe(false);
    expect(nothing.canPublishSources.length).toBeGreaterThan(0);
    // The teacher is never restricted.
    expect(
      publishRights('HOST', { microphone: false, camera: false, screenShare: false })
        .canPublishSources,
    ).toContain(TrackSource.MICROPHONE);
  });
  it('names rooms after the session, never after user input', () => {
    expect(roomNameFor('7f3c')).toBe('dhiyora-7f3c');
  });
});

describe('secondsBetween', () => {
  it('rounds and never goes negative', () => {
    expect(secondsBetween(at('2026-12-10T10:00:00Z'), at('2026-12-10T10:01:30.4Z'))).toBe(90);
    expect(secondsBetween(at('2026-12-10T10:01:00Z'), at('2026-12-10T10:00:00Z'))).toBe(0);
  });
});
