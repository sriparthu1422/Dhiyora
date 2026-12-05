import { DomainEvents } from './domain-events.js';

describe('DomainEvents', () => {
  const payload = { quizId: 'q1', classId: 'c1', schoolId: 's1' };

  it('runs every listener after publishing, and a failing one does not stop the others', async () => {
    const events = new DomainEvents();
    const seen: string[] = [];
    events.on('QuizPublished', () => {
      throw new Error('boom');
    });
    events.on('QuizPublished', async ({ quizId }) => {
      await Promise.resolve();
      seen.push(quizId);
    });
    expect(() => events.publish('QuizPublished', payload)).not.toThrow();
    await events.settled();
    expect(seen).toEqual(['q1']);
  });

  it('stops calling a listener once it is removed', async () => {
    const events = new DomainEvents();
    const listener = vi.fn();
    const off = events.on('QuizPublished', listener);
    off();
    events.publish('QuizPublished', payload);
    await events.settled();
    expect(listener).not.toHaveBeenCalled();
  });
});
