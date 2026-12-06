import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { apiPost, classWithInvitedStudent } from './helpers';

/**
 * Sprint 15 — screen sharing and classroom chat, with the real LiveKit server.
 *
 * A test machine may have no screen to capture (CI runs Linux without a display), so the page's
 * "share a screen" request returns a moving test pattern drawn on a canvas. Everything after the
 * browser's picker is real: the Share button, publishing to LiveKit and the student's view.
 */
async function fakeScreen(page: Page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
      const ctx = canvas.getContext('2d')!;
      let frame = 0;
      const draw = () => {
        frame += 1;
        ctx.fillStyle = frame % 2 ? '#4f46e5' : '#7c3aed';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#fff';
        ctx.font = '48px sans-serif';
        ctx.fillText(`Shared screen ${frame}`, 80, 120);
      };
      draw();
      setInterval(draw, 100);
      return canvas.captureStream(15);
    };
  });
}

async function liveNow(page: Page, classId: string): Promise<string> {
  const scheduled = await apiPost(page, `/classes/${classId}/live-sessions`, {
    title: `Chat check ${randomUUID().slice(0, 6)}`,
    scheduledStartAt: new Date(Date.now() + 2 * 60_000).toISOString(),
    durationMinutes: 30,
  });
  expect(scheduled.status()).toBe(201);
  const { session } = (await scheduled.json()) as { session: { id: string } };
  expect((await apiPost(page, `/live-sessions/${session.id}/start`)).status()).toBe(200);
  return session.id;
}

async function expectConnected(page: Page) {
  await expect(page.getByTestId('room-connection')).toHaveText('Connected', { timeout: 20_000 });
}

async function say(page: Page, text: string) {
  const box = page.getByTestId('chat-panel').getByRole('textbox', { name: 'Message' });
  await box.fill(text);
  await box.press('Enter');
  await expect(box).toHaveValue('');
}

const messages = (page: Page) => page.getByTestId('chat-message');

test.describe('Sprint 15 — screen sharing and classroom chat', () => {
  test('LIVE-07: the teacher shares a screen, the student sees it, and it stops', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { teacher, student, classUrl } = await classWithInvitedStudent(browser);
    const t = teacher.page;
    const s = student.page;
    const sessionId = await liveNow(t, classUrl.split('/').pop()!);
    await fakeScreen(t);
    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);

    // D5: students have no Share screen button (and their room pass can't publish a screen).
    await expect(s.getByRole('button', { name: 'Share screen' })).toHaveCount(0);

    await t.getByRole('button', { name: 'Share screen' }).click();
    await expect(t.getByRole('button', { name: 'Stop sharing' })).toHaveAttribute(
      'aria-pressed',
      'true',
      { timeout: 20_000 },
    );
    await expect(t.getByTestId('screen-share')).toContainText('You are sharing your screen');
    const shared = s.getByTestId('screen-share');
    await expect(shared).toContainText('E2E Teacher is sharing their screen', { timeout: 20_000 });
    await expect
      .poll(
        () => shared.getByTestId('screen-video').evaluate((v: HTMLVideoElement) => v.videoWidth),
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);

    await t.getByRole('button', { name: 'Stop sharing' }).click();
    await expect(t.getByRole('button', { name: 'Share screen' })).toBeVisible();
    await expect(shared).toHaveCount(0, { timeout: 20_000 });

    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await teacher.context.close();
    await student.context.close();
  });

  test('CHAT-01, CHAT-02: messages reach the class, survive a reload, and the teacher moderates', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const { teacher, student, studentIdentity, classUrl } = await classWithInvitedStudent(browser);
    const t = teacher.page;
    const s = student.page;
    const sessionId = await liveNow(t, classUrl.split('/').pop()!);
    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);
    await expect(s.getByTestId('chat-messages')).toContainText('No messages yet.');

    // CHAT-01: each side's message reaches the other, with names and the Teacher label.
    await say(s, 'Good morning!');
    await expect(messages(t).filter({ hasText: 'Good morning!' })).toContainText(
      studentIdentity.name,
      { timeout: 20_000 },
    );
    await say(t, 'Welcome, everyone');
    const fromTeacher = messages(s).filter({ hasText: 'Welcome, everyone' });
    await expect(fromTeacher).toContainText('Teacher', { timeout: 20_000 });

    // HTML is shown as text and never runs (D3).
    const html = `<img src=x onerror="window.__xss=1"> ${randomUUID().slice(0, 4)}`;
    await say(s, html);
    await expect(messages(t).filter({ hasText: html })).toHaveCount(1, { timeout: 20_000 });
    expect(await t.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await expect(t.locator('[data-testid="chat-messages"] img')).toHaveCount(0);

    // CHAT-02: the history is still there after reloading the page.
    await s.reload();
    await expectConnected(s);
    await expect(messages(s)).toHaveCount(3);
    await expect(messages(s).nth(0)).toContainText('Good morning!');
    await expect(messages(s).nth(1)).toContainText('Welcome, everyone');

    // D4: the teacher removes a message for everyone.
    await t
      .getByRole('button', { name: `Remove message from ${studentIdentity.name}` })
      .first()
      .click();
    await expect(messages(s).nth(0)).toContainText('Removed by the teacher', { timeout: 20_000 });
    await expect(messages(s).nth(0)).not.toContainText('Good morning!');
    await expect(s.getByRole('button', { name: /Remove message/ })).toHaveCount(0);

    // D4: the teacher turns student chat off; the teacher can still write.
    await t.getByTestId('chat-students-switch').click();
    await expect(s.getByTestId('chat-closed')).toHaveText(
      'The teacher has turned off chat for students.',
      { timeout: 20_000 },
    );
    await expect(s.getByRole('textbox', { name: 'Message' })).toHaveCount(0);
    await say(t, 'Listen for a moment');
    await expect(messages(s).filter({ hasText: 'Listen for a moment' })).toHaveCount(1, {
      timeout: 20_000,
    });
    await t.getByTestId('chat-students-switch').click();
    await say(s, 'Thank you');
    await expect(messages(t).filter({ hasText: 'Thank you' })).toHaveCount(1, { timeout: 20_000 });

    // After the class, the chat can be read but not added to.
    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await expect(s.getByTestId('room-status')).toHaveText('This class has ended.', {
      timeout: 20_000,
    });
    await expect(messages(s).filter({ hasText: 'Thank you' })).toHaveCount(1);
    await expect(s.getByTestId('chat-closed')).toHaveText(
      'The chat is open only while the class is live.',
    );

    await teacher.context.close();
    await student.context.close();
  });
});
