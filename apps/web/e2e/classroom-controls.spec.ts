import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { apiPost, classWithInvitedStudent } from './helpers';

/**
 * Sprint 16 — classroom controls, with the real LiveKit server. Every control goes through the
 * API and is enforced by LiveKit (room permissions, server-side mutes, disconnecting).
 */

async function liveNow(page: Page, classId: string): Promise<string> {
  const scheduled = await apiPost(page, `/classes/${classId}/live-sessions`, {
    title: `Controls check ${randomUUID().slice(0, 6)}`,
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

/** A screen to share: the test machine may have none (see screen-share-chat.spec.ts). */
async function fakeScreen(page: Page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
      const ctx = canvas.getContext('2d')!;
      let frame = 0;
      setInterval(() => {
        frame += 1;
        ctx.fillStyle = frame % 2 ? '#0ea5e9' : '#4f46e5';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }, 100);
      return canvas.captureStream(15);
    };
  });
}

/** Opens the teacher's menu for a student and toggles one setting. */
async function toggleSetting(t: Page, name: string, label: string) {
  await t.getByRole('button', { name: `Controls for ${name}` }).click();
  await t.getByRole('menuitemcheckbox', { name: label }).click();
  await expect(t.getByRole('menu')).toHaveCount(0);
}

test.describe('Sprint 16 — classroom controls', () => {
  test('LIVE-08, LIVE-09: raise hand, mute, and a microphone the student can’t turn back on', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { teacher, student, studentIdentity, classUrl } = await classWithInvitedStudent(browser);
    await student.context.grantPermissions(['camera', 'microphone']);
    const t = teacher.page;
    const s = student.page;
    const name = studentIdentity.name;
    const sessionId = await liveNow(t, classUrl.split('/').pop()!);
    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);
    const studentTile = t.getByTestId('video-tile').filter({ hasText: name });
    const micButton = s.getByRole('button', { name: 'Microphone', exact: true });

    // LIVE-08: the student raises a hand; the teacher sees it and lowers it.
    await s.getByRole('button', { name: 'Raise hand' }).click();
    await expect(s.getByRole('button', { name: 'Lower hand' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const hands = t.getByTestId('raised-hands');
    await expect(hands.getByTestId('raised-hand')).toContainText(name, { timeout: 20_000 });
    await hands.getByRole('button', { name: 'Lower' }).click();
    await expect(t.getByTestId('raised-hands')).toHaveCount(0);
    await expect(s.getByRole('button', { name: 'Raise hand' })).toHaveAttribute(
      'aria-pressed',
      'false',
      { timeout: 20_000 },
    );

    // LIVE-09, D1: the teacher mutes; LiveKit turns it off; the student may turn it on again.
    await micButton.click();
    await expect(studentTile).toHaveAttribute('data-microphone', 'on', { timeout: 20_000 });
    await t.getByRole('button', { name: `Mute ${name}` }).click();
    await expect(studentTile).toHaveAttribute('data-microphone', 'off', { timeout: 20_000 });
    await expect(s.getByText('The teacher turned off your microphone.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(micButton).toHaveAttribute('aria-pressed', 'false');
    await micButton.click();
    await expect(studentTile).toHaveAttribute('data-microphone', 'on', { timeout: 20_000 });

    // "Mute everyone".
    await t.getByRole('button', { name: 'Mute everyone' }).click();
    await expect(studentTile).toHaveAttribute('data-microphone', 'off', { timeout: 20_000 });

    // S16-3: the microphone is switched off for this student; LiveKit refuses it, also after a
    // reload (the new room pass doesn't include it).
    await micButton.click();
    await expect(studentTile).toHaveAttribute('data-microphone', 'on', { timeout: 20_000 });
    await toggleSetting(t, name, 'Can use microphone');
    await expect(studentTile).toHaveAttribute('data-microphone', 'off', { timeout: 20_000 });
    await expect(s.getByTestId('controls-locked')).toHaveText(
      'The teacher has turned off your microphone.',
      { timeout: 20_000 },
    );
    for (const reload of [false, true]) {
      if (reload) {
        await s.reload();
        await expectConnected(s);
      }
      await micButton.click();
      await expect(s.getByTestId('device-problem')).toContainText(
        'The teacher has turned off your microphone',
        { timeout: 20_000 },
      );
      await expect(studentTile).toHaveAttribute('data-microphone', 'off');
    }
    await toggleSetting(t, name, 'Can use microphone');
    await expect(s.getByTestId('controls-locked')).toHaveCount(0, { timeout: 20_000 });
    await micButton.click();
    await expect(studentTile).toHaveAttribute('data-microphone', 'on', { timeout: 20_000 });

    // D5: chat off for this student only.
    await toggleSetting(t, name, 'Can write in chat');
    await expect(s.getByTestId('chat-closed')).toHaveText(
      'The teacher has turned off chat for you.',
      { timeout: 20_000 },
    );
    await toggleSetting(t, name, 'Can write in chat');
    await expect(s.getByTestId('chat-panel').getByRole('textbox', { name: 'Message' })).toBeVisible(
      { timeout: 20_000 },
    );

    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await teacher.context.close();
    await student.context.close();
  });

  test('S16-4, S16-5: a student shares a screen when allowed, and is removed and let back in', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { teacher, student, studentIdentity, classUrl } = await classWithInvitedStudent(browser);
    const t = teacher.page;
    const s = student.page;
    const name = studentIdentity.name;
    const sessionId = await liveNow(t, classUrl.split('/').pop()!);
    await fakeScreen(s);
    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);

    // D2: no Share screen button until the teacher allows it.
    await expect(s.getByRole('button', { name: 'Share screen' })).toHaveCount(0);
    await toggleSetting(t, name, 'Can share screen');
    await s.getByRole('button', { name: 'Share screen' }).click({ timeout: 20_000 });
    const shared = t.getByTestId('screen-share');
    await expect(shared).toContainText(`${name} is sharing their screen`, { timeout: 20_000 });

    // Taking the permission away stops the screen on the server's side: LiveKit unpublishes it,
    // whatever the student's page does.
    await toggleSetting(t, name, 'Can share screen');
    await expect(shared).toHaveCount(0, { timeout: 20_000 });
    await expect(s.getByRole('button', { name: /Share screen|Stop sharing/ })).toHaveCount(0, {
      timeout: 20_000,
    });

    // D3: removed from this session; can't come back until let back in.
    await t.getByRole('button', { name: `Controls for ${name}` }).click();
    await t.getByRole('menuitem', { name: 'Remove from this class' }).click();
    await expect(s.getByTestId('room-problem')).toHaveText('You were removed from this class.', {
      timeout: 20_000,
    });
    await expect(t.getByTestId('removed-student')).toContainText(name);
    await expect(t.getByTestId('video-tile').filter({ hasText: name })).toHaveCount(0, {
      timeout: 20_000,
    });
    await s.reload();
    await expect(s.getByTestId('room-problem')).toHaveText(
      'The teacher removed you from this class. You can join again if the teacher lets you back in.',
      { timeout: 20_000 },
    );

    await t.getByTestId('removed-student').getByRole('button', { name: 'Let back in' }).click();
    await expect(t.getByTestId('removed-students')).toHaveCount(0);
    await s.reload();
    await expectConnected(s);
    await expect(t.getByTestId('video-tile').filter({ hasText: name })).toHaveCount(1, {
      timeout: 20_000,
    });

    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await teacher.context.close();
    await student.context.close();
  });
});
