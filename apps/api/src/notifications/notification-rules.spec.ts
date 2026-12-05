import { dedupeKeys, toNotificationView } from './notification-rules.js';

const row = (type: Parameters<typeof toNotificationView>[0]['type'], payload: unknown) => ({
  id: 'n1',
  type,
  payload,
  createdAt: new Date('2026-12-05T10:00:00Z'),
  readAt: null,
});

describe('notification rules', () => {
  it('builds the text and the student link for each type', () => {
    expect(
      toNotificationView(
        row('ASSIGNMENT_PUBLISHED', {
          classId: 'c1',
          className: 'Science 8A',
          title: 'Plant cells',
          assignmentId: 'a1',
          dueAt: '2026-12-08T11:30:00.000Z',
        }),
      ),
    ).toEqual({
      id: 'n1',
      type: 'ASSIGNMENT_PUBLISHED',
      title: 'New assignment: Plant cells',
      message: 'Science 8A',
      link: '/student/classes/c1/assignments/a1',
      dueAt: '2026-12-08T11:30:00.000Z',
      createdAt: '2026-12-05T10:00:00.000Z',
      readAt: null,
    });
    const quiz = toNotificationView(
      row('QUIZ_PUBLISHED', { classId: 'c1', className: 'Science 8A', title: 'Q', quizId: 'q1' }),
    );
    expect(quiz.link).toBe('/student/classes/c1/quizzes/q1');
    const due = toNotificationView(
      row('ASSIGNMENT_DUE_SOON', {
        classId: 'c1',
        className: 'Science 8A',
        title: 'A',
        assignmentId: 'a1',
      }),
    );
    expect(due.title).toBe('Due soon: A');
    expect(due.message).toBe('Science 8A · You haven’t handed it in yet.');
  });

  it('copes with a payload it does not recognise', () => {
    expect(toNotificationView(row('LIVE_CLASS_STARTING', 'nonsense'))).toMatchObject({
      title: 'Live class starting',
      message: '',
      link: null,
    });
  });

  it('S10-7: one notification per subject; a new due date or return is a new subject', () => {
    const due = new Date('2026-12-08T11:30:00Z');
    expect(dedupeKeys.assignmentDueSoon('a1', due)).not.toBe(
      dedupeKeys.assignmentDueSoon('a1', new Date('2026-12-09T11:30:00Z')),
    );
    expect(dedupeKeys.assignmentPublished('a1')).toBe('assignment.published:a1');
    expect(dedupeKeys.assignmentReturned('s1', 't1')).not.toBe(
      dedupeKeys.assignmentReturned('s1', 't2'),
    );
  });
});
