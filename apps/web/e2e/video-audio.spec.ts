import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { apiPost, classWithInvitedStudent } from './helpers';

/**
 * Sprint 14 — video and audio in live classes, with the real LiveKit server (`pnpm db:up`, CI) and
 * Chrome's simulated camera and microphone (playwright.config.ts).
 */

/** Schedules a class two minutes from now and starts it (the teacher may start 15 minutes early). */
async function liveNow(page: Page, classId: string): Promise<string> {
  const scheduled = await apiPost(page, `/classes/${classId}/live-sessions`, {
    title: `Video check ${randomUUID().slice(0, 6)}`,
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

/** The <video> in the tile is really showing frames. */
async function expectPlaying(tile: Locator) {
  await expect
    .poll(() => tile.getByTestId('tile-video').evaluate((v: HTMLVideoElement) => v.videoWidth), {
      timeout: 20_000,
    })
    .toBeGreaterThan(0);
}

/** How many <audio> elements on the page are playing a live microphone. */
function liveAudio(page: Page): Promise<number> {
  return page.locator('audio').evaluateAll(
    (els) =>
      els.filter((el) => {
        const stream = (el as HTMLAudioElement).srcObject as MediaStream | null;
        return !!stream && stream.getAudioTracks().some((t) => t.readyState === 'live');
      }).length,
  );
}

const teacherTile = (page: Page) =>
  page.getByTestId('video-tile').filter({ has: page.getByText('Teacher', { exact: true }) });

test.describe('Sprint 14 — video and audio', () => {
  test('LIVE-05, LIVE-06: camera and microphone reach the class and switch off again; devices are remembered', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const { teacher, student, studentIdentity, classUrl } = await classWithInvitedStudent(browser);
    await teacher.context.grantPermissions(['camera', 'microphone']);
    await student.context.grantPermissions(['camera', 'microphone']);
    const t = teacher.page;
    const s = student.page;
    const sessionId = await liveNow(t, classUrl.split('/').pop()!);

    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);

    // D2: everyone joins with the camera and microphone off.
    const seenByStudent = teacherTile(s);
    await expect(seenByStudent).toHaveAttribute('data-camera', 'off');
    await expect(seenByStudent).toHaveAttribute('data-microphone', 'off');
    await expect(seenByStudent.getByTestId('tile-mic-off')).toHaveCount(1);
    await expect(t.getByRole('button', { name: 'Camera' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(s.getByRole('button', { name: 'Microphone' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // LIVE-05: the teacher turns the camera on; the student sees it playing; then off again.
    await t.getByRole('button', { name: 'Camera' }).click();
    await expect(t.getByRole('button', { name: 'Camera' })).toHaveAttribute('aria-pressed', 'true');
    await expectPlaying(teacherTile(t)); // the teacher's own picture
    await expect(seenByStudent).toHaveAttribute('data-camera', 'on', { timeout: 20_000 });
    await expectPlaying(seenByStudent);
    await t.getByRole('button', { name: 'Camera' }).click();
    await expect(t.getByRole('button', { name: 'Camera' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(seenByStudent).toHaveAttribute('data-camera', 'off', { timeout: 20_000 });
    await expect(seenByStudent.getByTestId('tile-video')).toHaveCount(0);

    // LIVE-06: the teacher's microphone reaches the student, then switches off.
    await t.getByRole('button', { name: 'Microphone' }).click();
    await expect(seenByStudent).toHaveAttribute('data-microphone', 'on', { timeout: 20_000 });
    await expect(seenByStudent.getByTestId('tile-mic-off')).toHaveCount(0);
    await expect.poll(() => liveAudio(s), { timeout: 20_000 }).toBe(1);
    await expect.poll(() => liveAudio(t)).toBe(0); // your own voice is never played back
    await t.getByRole('button', { name: 'Microphone' }).click();
    await expect(seenByStudent).toHaveAttribute('data-microphone', 'off', { timeout: 20_000 });
    await expect(seenByStudent.getByTestId('tile-mic-off')).toHaveCount(1);

    // A student's camera reaches the teacher.
    await s.getByRole('button', { name: 'Camera' }).click();
    const studentSeenByTeacher = t
      .getByTestId('video-tile')
      .filter({ hasText: studentIdentity.name });
    await expect(studentSeenByTeacher).toHaveAttribute('data-camera', 'on', { timeout: 20_000 });
    await expectPlaying(studentSeenByTeacher);

    // S14-4: the teacher picks another microphone; the choice is remembered on this browser.
    const picker = t.getByTestId('device-microphone');
    await picker.click();
    const options = t.getByRole('option');
    expect(await options.count()).toBeGreaterThan(1);
    const chosen = (await options.nth(1).textContent())!.trim();
    await options.nth(1).click();
    await expect(picker).toHaveText(chosen);
    await t.reload();
    await expectConnected(t);
    await t.getByRole('button', { name: 'Microphone' }).click();
    await expect(t.getByRole('button', { name: 'Microphone' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(t.getByTestId('device-microphone')).toHaveText(chosen);

    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await teacher.context.close();
    await student.context.close();
  });

  test('S14-6: a blocked camera and a missing microphone are explained', async ({ browser }) => {
    test.setTimeout(90_000);
    const { teacher, student, classUrl } = await classWithInvitedStudent(browser);
    const sessionId = await liveNow(teacher.page, classUrl.split('/').pop()!);
    // The browser refuses the camera and finds no microphone.
    await student.context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = (constraints) =>
        Promise.reject(
          constraints?.video
            ? new DOMException('Permission denied', 'NotAllowedError')
            : new DOMException('Requested device not found', 'NotFoundError'),
        );
    });
    const s = student.page;
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(s);

    await s.getByRole('button', { name: 'Camera' }).click();
    const problem = s.getByTestId('device-problem');
    await expect(problem).toContainText('Your browser blocked the camera');
    await expect(problem).toContainText('site settings');
    await expect(s.getByRole('button', { name: 'Camera' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    await s.getByRole('button', { name: 'Microphone' }).click();
    await expect(problem).toContainText('No microphone found');
    await expect(s.getByRole('button', { name: 'Microphone' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // Still in the class.
    await expect(s.getByTestId('room-connection')).toHaveText('Connected');

    expect((await apiPost(teacher.page, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await teacher.context.close();
    await student.context.close();
  });

  test('S14-5: after the connection drops, the class reconnects with the camera still on', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { teacher, student, studentIdentity, classUrl } = await classWithInvitedStudent(browser);
    await student.context.grantPermissions(['camera', 'microphone']);
    const sessionId = await liveNow(teacher.page, classUrl.split('/').pop()!);
    const t = teacher.page;
    const s = student.page;
    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);
    await s.getByRole('button', { name: 'Camera' }).click();
    const studentSeenByTeacher = t
      .getByTestId('video-tile')
      .filter({ hasText: studentIdentity.name });
    await expect(studentSeenByTeacher).toHaveAttribute('data-camera', 'on', { timeout: 20_000 });

    await student.context.setOffline(true);
    await expect(s.getByTestId('room-connection')).toHaveText('Reconnecting…', {
      timeout: 30_000,
    });
    await expect(s.getByTestId('room-reconnecting')).toBeVisible();
    await student.context.setOffline(false);
    await expectConnected(s);
    await expect(s.getByTestId('room-reconnecting')).toHaveCount(0);
    await expect(s.getByRole('button', { name: 'Camera' })).toHaveAttribute('aria-pressed', 'true');
    await expect(studentSeenByTeacher).toHaveAttribute('data-camera', 'on', { timeout: 30_000 });
    await expectPlaying(studentSeenByTeacher);

    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await teacher.context.close();
    await student.context.close();
  });
});
