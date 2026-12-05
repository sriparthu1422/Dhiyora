import {
  canHandInAgain,
  gradeOutcome,
  handInStatus,
  handInTiming,
  marksWithinMaximum,
  visibleToStudent,
} from './assignment-rules.js';

const due = new Date('2027-01-10T09:00:00Z');
const before = new Date('2027-01-10T08:59:59Z');
const after = new Date('2027-01-10T09:00:01Z');

describe('handInTiming (ASM-03, S8-2)', () => {
  it('is on time up to and including the due moment', () => {
    expect(handInTiming(before, due, true)).toEqual({ late: false, closed: false });
    expect(handInTiming(due, due, true)).toEqual({ late: false, closed: false });
  });

  it('is late after the due date, and closed when late work is not accepted', () => {
    expect(handInTiming(after, due, true)).toEqual({ late: true, closed: false });
    expect(handInTiming(after, due, false)).toEqual({ late: true, closed: true });
  });

  it('is never late without a due date', () => {
    expect(handInTiming(after, null, false)).toEqual({ late: false, closed: false });
  });

  it('gives the hand-in status', () => {
    expect(handInStatus(false)).toBe('SUBMITTED');
    expect(handInStatus(true)).toBe('LATE');
  });
});

describe('canHandInAgain (S8-3)', () => {
  it('allows a new hand-in only before the teacher starts reviewing', () => {
    expect(canHandInAgain('SUBMITTED')).toBe(true);
    expect(canHandInAgain('LATE')).toBe(true);
    expect(canHandInAgain('UNDER_REVIEW')).toBe(false);
    expect(canHandInAgain('GRADED')).toBe(false);
    expect(canHandInAgain('RETURNED')).toBe(false);
  });
});

describe('gradeOutcome (ASM-04, S8-1)', () => {
  it('saves marks as GRADED and feedback alone as UNDER_REVIEW', () => {
    expect(gradeOutcome('SUBMITTED', { marks: 7, feedback: null, returnToStudent: false })).toEqual(
      { status: 'GRADED' },
    );
    expect(gradeOutcome('LATE', { marks: null, feedback: 'Good', returnToStudent: false })).toEqual(
      {
        status: 'UNDER_REVIEW',
      },
    );
    expect(
      gradeOutcome('GRADED', { marks: null, feedback: 'Redo', returnToStudent: false }),
    ).toEqual({ status: 'UNDER_REVIEW' });
  });

  it('returns work only with marks', () => {
    expect(gradeOutcome('SUBMITTED', { marks: 7, feedback: null, returnToStudent: true })).toEqual({
      status: 'RETURNED',
    });
    expect(
      gradeOutcome('SUBMITTED', { marks: null, feedback: 'x', returnToStudent: true }),
    ).toHaveProperty('error');
  });

  it('updates returned work only by returning it again', () => {
    expect(
      gradeOutcome('RETURNED', { marks: 8, feedback: null, returnToStudent: false }),
    ).toHaveProperty('error');
    expect(gradeOutcome('RETURNED', { marks: 8, feedback: null, returnToStudent: true })).toEqual({
      status: 'RETURNED',
    });
  });

  it('needs marks or feedback', () => {
    expect(
      gradeOutcome('SUBMITTED', { marks: null, feedback: null, returnToStudent: false }),
    ).toHaveProperty('error');
  });
});

describe('marks and visibility', () => {
  it('keeps marks within 0 and the maximum', () => {
    expect(marksWithinMaximum(0, 10)).toBe(true);
    expect(marksWithinMaximum(10, 10)).toBe(true);
    expect(marksWithinMaximum(10.01, 10)).toBe(false);
    expect(marksWithinMaximum(-1, 10)).toBe(false);
  });

  it('shows marks to the student only when returned', () => {
    expect(visibleToStudent('GRADED')).toBe(false);
    expect(visibleToStudent('UNDER_REVIEW')).toBe(false);
    expect(visibleToStudent('RETURNED')).toBe(true);
  });
});
