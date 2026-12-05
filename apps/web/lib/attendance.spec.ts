import { describe, expect, it } from 'vitest';
import { agoText, attendedText, dayText, rateText } from './attendance';

describe('attendance text', () => {
  it('shows the rate, or a dash when nothing counts', () => {
    expect(rateText({ rate: 92 })).toBe('92%');
    expect(rateText({ rate: null })).toBe('—');
    expect(attendedText({ attended: 1, counted: 1 })).toBe('1 of 1 day attended');
    expect(attendedText({ attended: 11, counted: 12 })).toBe('11 of 12 days attended');
  });

  it('shows a calendar date without moving it to another day', () => {
    expect(dayText('2026-12-05')).toContain('5');
    expect(dayText('2026-12-05')).toContain('2026');
  });

  it('describes how long ago something happened', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    expect(agoText('2026-12-05T11:59:40Z', now)).toBe('Just now');
    expect(agoText('2026-12-05T11:55:00Z', now)).toBe('5 min ago');
    expect(agoText('2026-12-05T09:00:00Z', now)).toBe('3 h ago');
  });
});
