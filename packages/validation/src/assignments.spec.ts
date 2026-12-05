import { describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_ACCEPT,
  ASSIGNMENT_MAX_FILES,
  assignmentFormSchema,
  assignmentTypeForName,
  checkAssignmentFile,
  createAssignmentSchema,
  gradeFormSchema,
  gradeSubmissionSchema,
  hasAtMostTwoDecimals,
  submitAssignmentFieldsSchema,
  updateAssignmentSchema,
} from './assignments.js';
import { MATERIAL_MAX_DOCUMENT_BYTES } from './materials.js';

describe('assignment file types (S8-4)', () => {
  it('allows documents and images but not video', () => {
    expect(assignmentTypeForName('essay.PDF')?.mimeType).toBe('application/pdf');
    expect(assignmentTypeForName('work.docx')?.kind).toBe('document');
    expect(assignmentTypeForName('photo.jpg')?.kind).toBe('image');
    expect(assignmentTypeForName('lesson.mp4')).toBeUndefined();
    expect(assignmentTypeForName('lesson.webm')).toBeUndefined();
    expect(assignmentTypeForName('logo.svg')).toBeUndefined();
    expect(ASSIGNMENT_ACCEPT).not.toContain('.mp4');
    expect(ASSIGNMENT_ACCEPT).toContain('.pdf');
  });

  it('checks the 25 MB limit', () => {
    expect(checkAssignmentFile({ name: 'a.pdf', size: 1000 })).toBeNull();
    expect(checkAssignmentFile({ name: 'a.pdf', size: 0 })).toMatch(/empty/);
    expect(checkAssignmentFile({ name: 'a.pdf', size: MATERIAL_MAX_DOCUMENT_BYTES + 1 })).toMatch(
      /25 MB/,
    );
    expect(checkAssignmentFile({ name: 'a.mp4', size: 10 })).toMatch(/cannot be uploaded/);
  });
});

describe('marks', () => {
  it('accepts at most 2 decimal places', () => {
    expect(hasAtMostTwoDecimals(10)).toBe(true);
    expect(hasAtMostTwoDecimals(7.25)).toBe(true);
    expect(hasAtMostTwoDecimals(0.1 + 0.2)).toBe(true);
    expect(hasAtMostTwoDecimals(7.125)).toBe(false);
  });
});

describe('create and update assignment', () => {
  it('trims text and defaults instructions to empty', () => {
    expect(createAssignmentSchema.parse({ title: '  Essay  ', maxMarks: 20 })).toEqual({
      title: 'Essay',
      instructions: '',
      maxMarks: 20,
    });
  });

  it('rejects a bad due date, maximum marks out of range and too many decimals', () => {
    const base = { title: 'Essay', maxMarks: 10 };
    expect(createAssignmentSchema.safeParse({ ...base, dueAt: 'tomorrow' }).success).toBe(false);
    expect(
      createAssignmentSchema.safeParse({ ...base, dueAt: '2027-01-10T09:00:00.000Z' }).success,
    ).toBe(true);
    expect(createAssignmentSchema.safeParse({ ...base, maxMarks: 0 }).success).toBe(false);
    expect(createAssignmentSchema.safeParse({ ...base, maxMarks: 1001 }).success).toBe(false);
    expect(createAssignmentSchema.safeParse({ ...base, maxMarks: 9.999 }).success).toBe(false);
    expect(createAssignmentSchema.safeParse({ ...base, title: '   ' }).success).toBe(false);
  });

  it('needs at least one change and allows clearing the due date', () => {
    expect(updateAssignmentSchema.safeParse({}).success).toBe(false);
    expect(updateAssignmentSchema.parse({ dueAt: null })).toEqual({ dueAt: null });
  });
});

describe('grading (S8-1)', () => {
  it('requires marks to return work, and marks or feedback to save', () => {
    expect(
      gradeSubmissionSchema.safeParse({ marks: null, feedback: 'Good', returnToStudent: true })
        .success,
    ).toBe(false);
    expect(
      gradeSubmissionSchema.safeParse({ marks: null, feedback: '  ', returnToStudent: false })
        .success,
    ).toBe(false);
    expect(
      gradeSubmissionSchema.parse({
        marks: null,
        feedback: ' Good start ',
        returnToStudent: false,
      }),
    ).toEqual({ marks: null, feedback: 'Good start', returnToStudent: false });
    expect(
      gradeSubmissionSchema.safeParse({ marks: -1, feedback: null, returnToStudent: false })
        .success,
    ).toBe(false);
    expect(
      gradeSubmissionSchema.safeParse({ marks: 8.5, feedback: null, returnToStudent: true })
        .success,
    ).toBe(true);
  });
});

describe('hand-in fields', () => {
  it('normalises keepFileIds and empty answers', () => {
    expect(submitAssignmentFieldsSchema.parse({})).toEqual({ textAnswer: null, keepFileIds: [] });
    expect(submitAssignmentFieldsSchema.parse({ textAnswer: '  ', keepFileIds: 'f1' })).toEqual({
      textAnswer: null,
      keepFileIds: ['f1'],
    });
    expect(submitAssignmentFieldsSchema.parse({ keepFileIds: ['a', 'b'] }).keepFileIds).toEqual([
      'a',
      'b',
    ]);
    expect(
      submitAssignmentFieldsSchema.safeParse({
        keepFileIds: Array.from({ length: ASSIGNMENT_MAX_FILES + 1 }, (_, i) => `f${i}`),
      }).success,
    ).toBe(false);
  });
});

describe('web forms', () => {
  it('checks maximum marks typed as text', () => {
    const form = { title: 'Essay', instructions: '', dueAt: '' };
    expect(assignmentFormSchema.safeParse({ ...form, maxMarks: '10' }).success).toBe(true);
    expect(assignmentFormSchema.safeParse({ ...form, maxMarks: 'ten' }).success).toBe(false);
    expect(assignmentFormSchema.safeParse({ ...form, maxMarks: '0' }).success).toBe(false);
  });

  it('allows empty marks (feedback only) but not text', () => {
    expect(gradeFormSchema.safeParse({ marks: '', feedback: 'ok' }).success).toBe(true);
    expect(gradeFormSchema.safeParse({ marks: 'abc', feedback: '' }).success).toBe(false);
    expect(gradeFormSchema.safeParse({ marks: '7.5', feedback: '' }).success).toBe(true);
  });
});
