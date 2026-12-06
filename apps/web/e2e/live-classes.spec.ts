import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { browserAs, classWithInvitedStudent, fixtures } from './helpers';

/** A datetime-local value `minutes` from now (local time). */
function localTime(minutes: number): string {
  const d = new Date(Date.now() + minutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Sprint 13 — live classes, through the UI and the real LiveKit server started by `pnpm db:up`
 * (and in CI). Camera and microphone come in Sprint 14; the room shows who is connected.
 */
test.describe('Sprint 13 — live classes', () => {
  test('LIVE-01 to LIVE-04, END-01: schedule, start, join with LiveKit, refuse outsiders, end', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { teacher, student, studentIdentity, className, classUrl } =
      await classWithInvitedStudent(browser);
    const t = teacher.page;
    // The fixture teacher keeps sessions from earlier runs, so each run gets its own title.
    const title = `Rivers revision ${randomUUID().slice(0, 6)}`;
    const s = student.page;

    // LIVE-01: the teacher schedules a class from the class page.
    await t.goto(classUrl);
    await t.getByRole('tab', { name: 'Live classes' }).click();
    await t.getByRole('button', { name: 'Schedule a live class' }).click();
    const dialog = t.getByRole('dialog', { name: 'Schedule a live class' });
    await dialog.getByLabel('Title').fill(title);
    await dialog.getByLabel('Starts').fill(localTime(5));
    await dialog.getByLabel('Length (minutes)').fill('30');
    await dialog.getByRole('button', { name: 'Schedule' }).click();
    await expect(dialog).toHaveCount(0);
    const item = t.getByTestId('live-session').filter({ hasText: title });
    await expect(item.getByTestId('live-phase')).toHaveText('Starting soon');

    // INT-02: the student sees it as upcoming, without a Join button, and the room waits.
    await s.goto('/student/live-classes');
    const upcoming = s.getByTestId('live-upcoming').getByTestId('live-session');
    await expect(upcoming).toContainText(title);
    await expect(upcoming).toContainText(className);
    await expect(upcoming.getByRole('link', { name: /Join/ })).toHaveCount(0);
    const list = (await (await s.request.get('/api/live-sessions')).json()) as {
      upcoming: { id: string }[];
    };
    const sessionId = list.upcoming[0]!.id;
    await s.goto(`/student/live-classes/${sessionId}`);
    await expect(s.getByTestId('room-status')).toContainText('hasn’t started yet');

    // LIVE-02: the teacher starts it and is connected to the LiveKit room.
    await item.getByRole('button', { name: /Start/ }).click();
    await expect(t).toHaveURL(new RegExp(`/teacher/live-classes/${sessionId}$`));
    await expect(t.getByTestId('room-connection')).toHaveText('Connected', { timeout: 20_000 });
    await expect(t.getByTestId('room-person').filter({ hasText: 'Teacher' })).toHaveCount(1);

    // LIVE-03: the student joins from the dashboard's "Live now" card.
    await s.goto('/student');
    const card = s.getByTestId('live-now-card');
    await expect(card).toContainText(title);
    await card.getByRole('link', { name: /Join/ }).click();
    await expect(s).toHaveURL(new RegExp(`/student/live-classes/${sessionId}$`));
    await expect(s.getByTestId('room-connection')).toHaveText('Connected', { timeout: 20_000 });
    await expect(s.getByTestId('room-person')).toHaveCount(2);
    await expect(s.getByTestId('room-people')).toContainText(`${studentIdentity.name}(you)`);
    // The teacher sees the student arrive.
    await expect(
      t.getByTestId('room-person').filter({ hasText: studentIdentity.name }),
    ).toHaveCount(1);

    // LIVE-04: a student of the same school who is not in the class cannot even see it.
    const outsider = await browserAs(browser, {
      email: fixtures().studentEmail,
      name: 'E2E Student',
    });
    await outsider.page.goto(`/student/live-classes/${sessionId}`);
    await expect(
      outsider.page.getByRole('heading', { name: 'Live class not found' }),
    ).toBeVisible();
    await outsider.context.close();

    // END-01: the teacher ends the class; the student is disconnected and told why.
    await t.getByRole('button', { name: 'End class' }).click();
    await t
      .getByRole('dialog', { name: `End “${title}” for everyone?` })
      .getByRole('button', { name: 'End class' })
      .click();
    await expect(t).toHaveURL(/\/teacher\/live-classes$/);
    // LiveKit closes the room; the page re-reads the session and replaces the classroom.
    await expect(s.getByTestId('room-status')).toHaveText('This class has ended.', {
      timeout: 20_000,
    });
    await expect(s.getByTestId('room-connection')).toHaveCount(0);
    await expect(s.getByTestId('room-person')).toHaveCount(0);

    // END-02: it is listed as ended for both.
    await s.goto('/student/live-classes');
    await expect(
      s.getByTestId('live-past').getByTestId('live-session').filter({ hasText: title }),
    ).toContainText('Ended');
    await expect(
      t.getByTestId('live-past').getByTestId('live-session').filter({ hasText: title }),
    ).toContainText('Ended');

    await teacher.context.close();
    await student.context.close();
  });
});
