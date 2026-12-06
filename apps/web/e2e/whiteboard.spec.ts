import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { expect, type Page, test } from '@playwright/test';
import { apiPost, classWithInvitedStudent } from './helpers';

/**
 * Sprint 17 — the live class whiteboard, with the real LiveKit server. Every change goes through
 * the API (checked and saved) and reaches the other page through the room. A canvas has no page
 * elements to inspect, so the checks read the board's screen-reader summary and its pixels.
 */

async function liveNow(page: Page, classId: string): Promise<string> {
  const scheduled = await apiPost(page, `/classes/${classId}/live-sessions`, {
    title: `Whiteboard check ${randomUUID().slice(0, 6)}`,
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

const summary = (page: Page) => page.getByTestId('whiteboard-summary');

/** Drags across the board, from and to fractions of its size. */
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const canvas = page.getByTestId('whiteboard-canvas').locator('canvas').first();
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 12 });
  await page.mouse.up();
}

/** Pixels that are not white on the board's canvas: something was drawn there (WB-01). */
async function inkPixels(page: Page): Promise<number> {
  return page
    .getByTestId('whiteboard-canvas')
    .locator('canvas')
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 0 && data[i]! < 230) dark += 1;
      return dark;
    });
}

/** A real 8 × 8 indigo PNG (the browser must be able to show it). */
function png(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(8, 0);
  header.writeUInt32BE(8, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(8).fill([79, 70, 229]).flat())]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(8).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.describe('Sprint 17 — whiteboard', () => {
  test('WB-01 to WB-05: draw, see it on the other page, draw together, undo, and reload', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { teacher, student, classUrl } = await classWithInvitedStudent(browser);
    const t = teacher.page;
    const s = student.page;
    const sessionId = await liveNow(t, classUrl.split('/').pop()!);
    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);

    // Students see the board only once the teacher shows it.
    await expect(s.getByTestId('whiteboard')).toHaveCount(0);
    await t.getByRole('button', { name: 'Show whiteboard' }).click();
    await expect(summary(t)).toHaveText('Page 1 of 1, 0 items.');
    await expect(summary(s)).toHaveText('Page 1 of 1, 0 items.', { timeout: 20_000 });
    // D3: not allowed to draw yet, so no tools.
    await expect(s.getByTestId('whiteboard')).toContainText(
      'The teacher hasn’t let you draw on the whiteboard.',
    );
    await expect(s.getByRole('toolbar', { name: 'Whiteboard tools' })).toHaveCount(0);

    // WB-01, WB-02: the teacher draws; it renders, and the student sees it.
    expect(await inkPixels(t)).toBe(0);
    await drag(t, [0.1, 0.2], [0.4, 0.5]);
    await expect(summary(t)).toHaveText('Page 1 of 1, 1 item: 1 drawing.');
    expect(await inkPixels(t)).toBeGreaterThan(50);
    await expect(summary(s)).toHaveText('Page 1 of 1, 1 item: 1 drawing.', { timeout: 20_000 });
    await expect.poll(() => inkPixels(s), { timeout: 10_000 }).toBeGreaterThan(20);

    // WB-04: undo and redo, seen by everyone.
    await t.getByRole('button', { name: 'Undo' }).click();
    await expect(summary(s)).toHaveText('Page 1 of 1, 0 items.', { timeout: 20_000 });
    await t.getByRole('button', { name: 'Redo' }).click();
    await expect(summary(s)).toHaveText('Page 1 of 1, 1 item: 1 drawing.', { timeout: 20_000 });

    // D3: "Everyone can draw"; WB-03: both draw at the same time.
    await t.getByTestId('whiteboard-everyone-switch').click();
    await expect(s.getByRole('toolbar', { name: 'Whiteboard tools' })).toBeVisible({
      timeout: 20_000,
    });
    await Promise.all([drag(t, [0.5, 0.2], [0.8, 0.3]), drag(s, [0.5, 0.6], [0.8, 0.8])]);
    for (const page of [t, s]) {
      await expect(summary(page)).toHaveText('Page 1 of 1, 3 items: 3 drawings.', {
        timeout: 20_000,
      });
    }

    // Text and shapes.
    await t.getByRole('button', { name: 'Text', exact: true }).click();
    await t.getByTestId('whiteboard-canvas').scrollIntoViewIfNeeded();
    const box = (await t.getByTestId('whiteboard-canvas').boundingBox())!;
    await t.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.8);
    await t.getByTestId('whiteboard-text-input').fill('Photosynthesis');
    await t.getByTestId('whiteboard-text-input').press('Enter');
    await s.getByRole('button', { name: 'Rectangle' }).click();
    await drag(s, [0.2, 0.6], [0.3, 0.7]);
    await expect(summary(s)).toHaveText(
      'Page 1 of 1, 5 items: 3 drawings, 1 text, 1 rectangle. Text: Photosynthesis.',
      { timeout: 20_000 },
    );

    // D5: the teacher adds a page; the student follows.
    await t.getByRole('button', { name: 'Add page' }).click();
    await expect(summary(s)).toHaveText('Page 2 of 2, 0 items.', { timeout: 20_000 });
    await t.getByRole('button', { name: 'Previous page' }).click();
    await expect(summary(s)).toHaveText(/^Page 1 of 2, 5 items/, { timeout: 20_000 });

    // WB-05: the student reloads: the board comes back from the server.
    await s.reload();
    await expectConnected(s);
    await expect(summary(s)).toHaveText(
      'Page 1 of 2, 5 items: 3 drawings, 1 text, 1 rectangle. Text: Photosynthesis.',
      { timeout: 20_000 },
    );

    // Export: a PNG of the page.
    const download = t.waitForEvent('download');
    await t.getByRole('button', { name: 'Export PNG' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^Whiteboard-check-\w+-page-1\.png$/);
    const bytes = await readFile((await file.path())!);
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');

    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await teacher.context.close();
    await student.context.close();
  });

  test('images, saved copies, and the board after the class', async ({ browser }) => {
    test.setTimeout(180_000);
    const { teacher, student, classUrl } = await classWithInvitedStudent(browser);
    const t = teacher.page;
    const s = student.page;
    const sessionId = await liveNow(t, classUrl.split('/').pop()!);
    await t.goto(`/teacher/live-classes/${sessionId}`);
    await s.goto(`/student/live-classes/${sessionId}`);
    await expectConnected(t);
    await expectConnected(s);
    await t.getByRole('button', { name: 'Show whiteboard' }).click();

    // D7: an image from the teacher, served through the site to the student.
    await t
      .getByTestId('whiteboard-image-input')
      .setInputFiles({ name: 'cell.png', mimeType: 'image/png', buffer: png() });
    await expect(summary(s)).toHaveText('Page 1 of 1, 1 item: 1 image.', { timeout: 20_000 });

    // S17-3: save a copy, change the board, and bring the copy back for everyone.
    await t.getByRole('button', { name: 'Save a copy' }).click();
    await expect(t.getByText('A copy of the whiteboard was saved.')).toBeVisible();
    await t.getByRole('button', { name: 'Pen' }).click();
    await drag(t, [0.1, 0.1], [0.3, 0.3]);
    await expect(summary(s)).toHaveText('Page 1 of 1, 2 items: 1 image, 1 drawing.', {
      timeout: 20_000,
    });
    await t.getByRole('button', { name: 'Saved copies' }).click();
    await t.getByTestId('whiteboard-copies').getByRole('button', { name: 'Bring back' }).click();
    await expect(t.getByRole('dialog')).toHaveCount(0);
    await expect(summary(s)).toHaveText('Page 1 of 1, 1 item: 1 image.', { timeout: 20_000 });
    await expect(summary(t)).toHaveText('Page 1 of 1, 1 item: 1 image.', { timeout: 20_000 });
    // The teacher keeps drawing on the restored board.
    await drag(t, [0.6, 0.6], [0.8, 0.8]);
    await expect(summary(s)).toHaveText('Page 1 of 1, 2 items: 1 image, 1 drawing.', {
      timeout: 20_000,
    });

    // After the class the board is kept, read-only, and can be exported.
    expect((await apiPost(t, `/live-sessions/${sessionId}/end`)).status()).toBe(200);
    await s.reload();
    await expect(s.getByTestId('room-status')).toHaveText('This class has ended.');
    await expect(summary(s)).toHaveText('Page 1 of 1, 2 items: 1 image, 1 drawing.');
    await expect(s.getByRole('toolbar', { name: 'Whiteboard tools' })).toHaveCount(0);
    await expect(s.getByRole('button', { name: 'Export PNG' })).toBeVisible();

    await teacher.context.close();
    await student.context.close();
  });
});
