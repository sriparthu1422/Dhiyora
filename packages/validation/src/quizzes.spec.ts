import { describe, expect, it } from 'vitest';
import {
  adjustMarksSchema,
  createQuizSchema,
  normaliseShortAnswer,
  questionInputSchema,
  QUIZ_MAX_QUESTIONS,
  quizFormSchema,
  saveAnswersSchema,
  updateQuizSchema,
} from './quizzes.js';

describe('short answers (S9-1)', () => {
  it('ignores capital letters and extra spaces', () => {
    expect(normaliseShortAnswer('  Photo   Synthesis ')).toBe('photo synthesis');
    expect(normaliseShortAnswer('PARIS')).toBe(normaliseShortAnswer('paris'));
    // The same letter written with a combining accent.
    expect(normaliseShortAnswer('Café')).toBe(normaliseShortAnswer('Café'));
  });
});

describe('create and update quiz', () => {
  it('trims text, defaults the description and keeps the settings', () => {
    expect(createQuizSchema.parse({ title: '  Fractions ', maxAttempts: 2 })).toEqual({
      title: 'Fractions',
      description: '',
      maxAttempts: 2,
    });
  });

  it('checks the time limit, attempts and dates (S9-L)', () => {
    const base = { title: 'Quiz' };
    expect(createQuizSchema.safeParse({ ...base, timeLimitMinutes: 0 }).success).toBe(false);
    expect(createQuizSchema.safeParse({ ...base, timeLimitMinutes: 301 }).success).toBe(false);
    expect(createQuizSchema.safeParse({ ...base, timeLimitMinutes: 1.5 }).success).toBe(false);
    expect(createQuizSchema.safeParse({ ...base, timeLimitMinutes: null }).success).toBe(true);
    expect(createQuizSchema.safeParse({ ...base, maxAttempts: 6 }).success).toBe(false);
    expect(createQuizSchema.safeParse({ ...base, maxAttempts: 0 }).success).toBe(false);
    expect(createQuizSchema.safeParse({ ...base, closesAt: 'friday' }).success).toBe(false);
    expect(
      createQuizSchema.safeParse({
        ...base,
        opensAt: '2027-01-10T10:00:00.000Z',
        closesAt: '2027-01-10T09:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('needs at least one change', () => {
    expect(updateQuizSchema.safeParse({}).success).toBe(false);
    expect(updateQuizSchema.parse({ closesAt: null })).toEqual({ closesAt: null });
  });
});

describe('questions', () => {
  it('accepts each question type', () => {
    expect(
      questionInputSchema.parse({
        type: 'MULTIPLE_CHOICE',
        prompt: ' 2 + 2 ',
        marks: 1,
        options: ['3', ' 4 '],
        correctOption: 1,
      }),
    ).toEqual({
      type: 'MULTIPLE_CHOICE',
      prompt: '2 + 2',
      marks: 1,
      options: ['3', '4'],
      correctOption: 1,
    });
    expect(
      questionInputSchema.safeParse({
        type: 'TRUE_FALSE',
        prompt: 'The sun is a star',
        marks: 0.5,
        correctAnswer: true,
      }).success,
    ).toBe(true);
    expect(
      questionInputSchema.safeParse({
        type: 'SHORT_ANSWER',
        prompt: 'Capital of France?',
        marks: 2,
        acceptedAnswers: ['Paris'],
      }).success,
    ).toBe(true);
  });

  it('rejects bad choices, marks and answers', () => {
    const mc = { type: 'MULTIPLE_CHOICE', prompt: 'Pick', marks: 1, correctOption: 0 };
    expect(questionInputSchema.safeParse({ ...mc, options: ['only one'] }).success).toBe(false);
    expect(
      questionInputSchema.safeParse({ ...mc, options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })
        .success,
    ).toBe(false);
    expect(questionInputSchema.safeParse({ ...mc, options: ['Yes', ' yes'] }).success).toBe(false);
    expect(
      questionInputSchema.safeParse({ ...mc, options: ['a', 'b'], correctOption: 2 }).success,
    ).toBe(false);
    expect(questionInputSchema.safeParse({ ...mc, options: ['a', 'b'], marks: 0.25 }).success).toBe(
      false,
    );
    expect(questionInputSchema.safeParse({ ...mc, options: ['a', 'b'], marks: 101 }).success).toBe(
      false,
    );
    expect(
      questionInputSchema.safeParse({ ...mc, options: ['a', 'b'], marks: 1.555 }).success,
    ).toBe(false);
    expect(
      questionInputSchema.safeParse({
        type: 'SHORT_ANSWER',
        prompt: 'Q',
        marks: 1,
        acceptedAnswers: [],
      }).success,
    ).toBe(false);
    expect(questionInputSchema.safeParse({ type: 'ESSAY', prompt: 'Q', marks: 1 }).success).toBe(
      false,
    );
    expect(
      questionInputSchema.safeParse({
        type: 'TRUE_FALSE',
        prompt: 'x'.repeat(2001),
        marks: 1,
        correctAnswer: false,
      }).success,
    ).toBe(false);
  });
});

describe('answers and marks', () => {
  it('accepts text, true/false and null (cleared) answers', () => {
    expect(saveAnswersSchema.parse({ answers: { q1: 'b', q2: true, q3: null } })).toEqual({
      answers: { q1: 'b', q2: true, q3: null },
    });
    expect(saveAnswersSchema.safeParse({ answers: { q1: 5 } }).success).toBe(false);
    expect(saveAnswersSchema.safeParse({ answers: { q1: 'x'.repeat(501) } }).success).toBe(false);
    const tooMany = Object.fromEntries(
      Array.from({ length: QUIZ_MAX_QUESTIONS + 1 }, (_, i) => [`q${i}`, 'a']),
    );
    expect(saveAnswersSchema.safeParse({ answers: tooMany }).success).toBe(false);
  });

  it('checks the teacher’s mark changes', () => {
    expect(adjustMarksSchema.safeParse({ marks: {} }).success).toBe(false);
    expect(adjustMarksSchema.safeParse({ marks: { q1: -1 } }).success).toBe(false);
    expect(adjustMarksSchema.safeParse({ marks: { q1: 1.5 } }).success).toBe(true);
  });
});

describe('web form', () => {
  it('reads numbers typed as text', () => {
    const form = { title: 'Quiz', description: '', opensAt: '', closesAt: '' };
    expect(
      quizFormSchema.safeParse({ ...form, timeLimitMinutes: '', maxAttempts: '1' }).success,
    ).toBe(true);
    expect(
      quizFormSchema.safeParse({ ...form, timeLimitMinutes: '20', maxAttempts: '3' }).success,
    ).toBe(true);
    expect(
      quizFormSchema.safeParse({ ...form, timeLimitMinutes: '0', maxAttempts: '1' }).success,
    ).toBe(false);
    expect(
      quizFormSchema.safeParse({ ...form, timeLimitMinutes: '', maxAttempts: '' }).success,
    ).toBe(false);
    expect(
      quizFormSchema.safeParse({ ...form, timeLimitMinutes: '', maxAttempts: '9' }).success,
    ).toBe(false);
  });
});
