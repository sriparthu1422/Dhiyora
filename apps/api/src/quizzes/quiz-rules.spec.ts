import {
  acceptsAnswers,
  adjustMarks,
  attemptDeadline,
  availability,
  bestScore,
  canReview,
  fitsQuestion,
  isOverdue,
  type MarkableQuestion,
  markAttempt,
  markQuestion,
  NETWORK_GRACE_MS,
  startRefusal,
} from './quiz-rules.js';

const at = (iso: string) => new Date(iso);
const opens = at('2027-01-10T09:00:00Z');
const closes = at('2027-01-10T10:00:00Z');

const mc: MarkableQuestion = {
  id: 'q1',
  marks: 2,
  key: { type: 'MULTIPLE_CHOICE', optionIds: ['a', 'b', 'c'], correctOptionId: 'b' },
};
const tf: MarkableQuestion = {
  id: 'q2',
  marks: 1,
  key: { type: 'TRUE_FALSE', correctAnswer: false },
};
const sa: MarkableQuestion = {
  id: 'q3',
  marks: 3,
  key: { type: 'SHORT_ANSWER', acceptedAnswers: ['Photosynthesis', 'photo synthesis'] },
};

describe('availability', () => {
  it('is upcoming before opening, open until closing, closed from the closing time', () => {
    expect(availability(at('2027-01-10T08:59:59Z'), opens, closes)).toBe('upcoming');
    expect(availability(opens, opens, closes)).toBe('open');
    expect(availability(at('2027-01-10T09:59:59Z'), opens, closes)).toBe('open');
    expect(availability(closes, opens, closes)).toBe('closed');
    expect(availability(at('2030-01-01T00:00:00Z'), null, null)).toBe('open');
  });
});

describe('deadline (S9-2)', () => {
  it('is the start plus the time limit, never later than closing', () => {
    expect(attemptDeadline(at('2027-01-10T09:00:00Z'), 600, closes)).toEqual(
      at('2027-01-10T09:10:00Z'),
    );
    expect(attemptDeadline(at('2027-01-10T09:55:00Z'), 600, closes)).toEqual(closes);
    expect(attemptDeadline(opens, null, closes)).toEqual(closes);
    expect(attemptDeadline(opens, 60, null)).toEqual(at('2027-01-10T09:01:00Z'));
    expect(attemptDeadline(opens, null, null)).toBeNull();
  });

  it('accepts answers up to 10 seconds late, then the attempt is overdue', () => {
    const deadline = at('2027-01-10T09:10:00Z');
    const justInGrace = new Date(deadline.getTime() + NETWORK_GRACE_MS);
    const afterGrace = new Date(justInGrace.getTime() + 1);
    expect(acceptsAnswers(justInGrace, deadline)).toBe(true);
    expect(isOverdue(justInGrace, deadline)).toBe(false);
    expect(acceptsAnswers(afterGrace, deadline)).toBe(false);
    expect(isOverdue(afterGrace, deadline)).toBe(true);
    expect(isOverdue(afterGrace, null)).toBe(false);
  });
});

describe('marking (QUIZ-03, S9-1)', () => {
  it('gives full marks for correct answers only', () => {
    expect(markQuestion(mc, 'b')).toBe(2);
    expect(markQuestion(mc, 'a')).toBe(0);
    expect(markQuestion(tf, false)).toBe(1);
    expect(markQuestion(tf, true)).toBe(0);
    expect(markQuestion(tf, 'false')).toBe(0);
    expect(markQuestion(mc, undefined)).toBe(0);
  });

  it('matches short answers without regard to case or extra spaces', () => {
    expect(markQuestion(sa, '  PHOTOSYNTHESIS ')).toBe(3);
    expect(markQuestion(sa, 'Photo   Synthesis')).toBe(3);
    expect(markQuestion(sa, 'photosynthesi')).toBe(0);
    expect(markQuestion(sa, '   ')).toBe(0);
  });

  it('adds up an attempt', () => {
    const result = markAttempt([mc, tf, sa], { q1: 'b', q2: true, q3: 'photosynthesis' });
    expect(result.score).toBe(5);
    expect(result.questionMarks).toEqual({
      q1: { marks: 2, adjusted: false },
      q2: { marks: 0, adjusted: false },
      q3: { marks: 3, adjusted: false },
    });
    expect(markAttempt([mc, tf, sa], {}).score).toBe(0);
  });

  it('checks the answer fits the question', () => {
    expect(fitsQuestion(mc.key, 'c')).toBe(true);
    expect(fitsQuestion(mc.key, 'z')).toBe(false);
    expect(fitsQuestion(mc.key, true)).toBe(false);
    expect(fitsQuestion(tf.key, 'true')).toBe(false);
    expect(fitsQuestion(sa.key, 'anything')).toBe(true);
    expect(fitsQuestion(sa.key, false)).toBe(false);
  });
});

describe('teacher changes short-answer marks (S9-1)', () => {
  const marked = markAttempt([mc, tf, sa], { q1: 'b', q3: 'sunlight' });

  it('updates the question and the score', () => {
    const result = adjustMarks([mc, tf, sa], marked.questionMarks, { q3: 1.5 });
    expect(result).toEqual({
      questionMarks: { ...marked.questionMarks, q3: { marks: 1.5, adjusted: true } },
      score: 3.5,
    });
  });

  it('refuses other question types and marks out of range', () => {
    expect(adjustMarks([mc, tf, sa], marked.questionMarks, { q1: 0 })).toEqual({
      error: 'Only short-answer marks can be changed.',
    });
    expect(adjustMarks([mc, tf, sa], marked.questionMarks, { q3: 4 })).toEqual({
      error: 'Marks must be between 0 and 3.',
    });
    expect(adjustMarks([mc, tf, sa], marked.questionMarks, { nope: 1 })).toHaveProperty('error');
  });
});

describe('attempts (QUIZ-04, S9-3)', () => {
  const base = {
    now: at('2027-01-10T09:30:00Z'),
    opensAt: opens,
    closesAt: closes,
    maxAttempts: 2,
    attemptsUsed: 0,
    inProgress: false,
  };

  it('allows a start while open with attempts left', () => {
    expect(startRefusal(base)).toBeNull();
    expect(startRefusal({ ...base, attemptsUsed: 1 })).toBeNull();
  });

  it('refuses before opening, after closing, with no attempts left or one in progress', () => {
    expect(startRefusal({ ...base, now: at('2027-01-10T08:00:00Z') })).toMatch(/not opened/);
    expect(startRefusal({ ...base, now: closes })).toMatch(/closed/);
    expect(startRefusal({ ...base, attemptsUsed: 2 })).toMatch(/no attempts left/);
    expect(startRefusal({ ...base, inProgress: true })).toMatch(/in progress/);
  });

  it('counts the best score', () => {
    expect(bestScore([3, null, 7.5, 5])).toBe(7.5);
    expect(bestScore([null])).toBeNull();
    expect(bestScore([])).toBeNull();
  });

  it('shows the review only once the quiz has closed (S9-4)', () => {
    expect(canReview(at('2027-01-10T09:59:59Z'), closes)).toBe(false);
    expect(canReview(closes, closes)).toBe(true);
    expect(canReview(closes, null)).toBe(false);
  });
});
