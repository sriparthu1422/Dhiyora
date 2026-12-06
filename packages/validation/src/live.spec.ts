import { describe, expect, it } from 'vitest';
import { liveFormSchema, scheduleLiveSessionSchema, updateLiveSessionSchema } from './live.js';

const valid = {
  title: 'Algebra review',
  scheduledStartAt: '2026-12-10T10:00:00+05:30',
  durationMinutes: 45,
};

describe('scheduleLiveSessionSchema', () => {
  it('accepts a title, a start time with offset and a length', () => {
    expect(scheduleLiveSessionSchema.parse({ ...valid, title: '  Algebra review ' }).title).toBe(
      'Algebra review',
    );
  });

  it.each([
    ['an empty title', { ...valid, title: '   ' }],
    ['a start time without an offset', { ...valid, scheduledStartAt: '2026-12-10T10:00:00' }],
    ['a length under 5 minutes', { ...valid, durationMinutes: 4 }],
    ['a length over 4 hours (S13-D3)', { ...valid, durationMinutes: 241 }],
    ['part minutes', { ...valid, durationMinutes: 30.5 }],
    ['a long description', { ...valid, description: 'x'.repeat(2001) }],
  ])('rejects %s', (_case, input) => {
    expect(scheduleLiveSessionSchema.safeParse(input).success).toBe(false);
  });

  it('allows exactly 4 hours', () => {
    expect(scheduleLiveSessionSchema.safeParse({ ...valid, durationMinutes: 240 }).success).toBe(
      true,
    );
  });
});

describe('updateLiveSessionSchema', () => {
  it('accepts a single change', () => {
    expect(updateLiveSessionSchema.safeParse({ durationMinutes: 60 }).success).toBe(true);
  });

  it('rejects an empty change', () => {
    expect(updateLiveSessionSchema.safeParse({}).success).toBe(false);
  });
});

describe('liveFormSchema', () => {
  const form = {
    title: 'Revision',
    description: '',
    startsAt: '2026-12-10T10:00',
    durationMinutes: '45',
  };
  it('accepts the form as typed', () => {
    expect(liveFormSchema.safeParse(form).success).toBe(true);
  });
  it.each(['', '4', '241', '30.5', 'abc'])('rejects the length "%s"', (durationMinutes) => {
    expect(liveFormSchema.safeParse({ ...form, durationMinutes }).success).toBe(false);
  });
  it('needs a date and time', () => {
    expect(liveFormSchema.safeParse({ ...form, startsAt: '' }).success).toBe(false);
  });
});
