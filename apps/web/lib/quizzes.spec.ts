import { describe, expect, it } from 'vitest';
import { answerText, countdownText, timeLimitText } from './quizzes';

describe('quiz text', () => {
  it('describes the time limit', () => {
    expect(timeLimitText(null)).toBe('No time limit');
    expect(timeLimitText(1)).toBe('1 minute');
    expect(timeLimitText(45)).toBe('45 minutes');
    expect(timeLimitText(60)).toBe('1 h');
    expect(timeLimitText(90)).toBe('1 h 30 min');
  });

  it('shows the countdown, rounding up and never below zero', () => {
    expect(countdownText(725_000)).toBe('12:05');
    expect(countdownText(500)).toBe('0:01');
    expect(countdownText(-3000)).toBe('0:00');
    expect(countdownText(3_725_000)).toBe('1:02:05');
  });

  it('shows answers as text', () => {
    const mc = { type: 'MULTIPLE_CHOICE' as const, options: [{ id: 'a', text: 'Four' }] };
    const tf = { type: 'TRUE_FALSE' as const, options: null };
    const sa = { type: 'SHORT_ANSWER' as const, options: null };
    expect(answerText(mc, 'a')).toBe('Four');
    expect(answerText(mc, 'z')).toBe('No answer');
    expect(answerText(tf, false)).toBe('False');
    expect(answerText(sa, '  ')).toBe('No answer');
    expect(answerText(sa, 'Photosynthesis')).toBe('Photosynthesis');
    expect(answerText(sa)).toBe('No answer');
  });
});
