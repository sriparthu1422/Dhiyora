import { randomUUID } from 'node:crypto';
import { type Browser, devices, expect, type Page, test } from '@playwright/test';
import { apiPost, fixtures, signInAs } from './helpers';

test.describe('Sprint 12 — hardening', () => {
  test('S12-5: pages send the browser security headers; the API keeps its own', async ({
    page,
  }) => {
    const login = await page.request.get('/login');
    const headers = login.headers();
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy']).toContain("object-src 'none'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    // Sprint 14: camera, microphone and screen capture for this site only; the rest stay off.
    const policy = headers['permissions-policy'];
    expect(policy).toContain('camera=(self)');
    expect(policy).toContain('microphone=(self)');
    expect(policy).toContain('display-capture=(self)');
    expect(policy).toContain('geolocation=()');
    expect(policy).not.toContain('*');
    expect(headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');

    // The API answers through the same site with helmet's headers, not a second copy of these.
    const api = await page.request.get('/api/health');
    expect(api.headers()['x-content-type-options']).toBe('nosniff');
    expect(api.headers()['permissions-policy']).toBeUndefined();

    // The sign-in page still loads and works under these headers.
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /Sign in/ })).toBeVisible();
  });

  test('S12-3 XSS: HTML in a class name is shown as text and never runs', async ({ page }) => {
    const { teacherEmail, school } = fixtures();
    await signInAs(page, { email: teacherEmail, name: 'E2E Teacher' });
    const name = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script> ${randomUUID().slice(0, 4)}`;
    const created = await apiPost(page, `/schools/${school.id}/classes`, { name });
    expect(created.status()).toBe(201);
    const { class: klass } = (await created.json()) as { class: { id: string } };

    await page.goto(`/teacher/classes/${klass.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await page.goto('/teacher/classes');
    await expect(page.getByText(name)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBe(
      undefined,
    );
    expect(await page.locator('img[src="x"]').count()).toBe(0);
  });

  test('S12-6: removing a subject asks first', async ({ page }) => {
    const { teacherEmail, school } = fixtures();
    await signInAs(page, { email: teacherEmail, name: 'E2E Teacher' });
    const created = await apiPost(page, `/schools/${school.id}/classes`, {
      name: `Chemistry ${randomUUID().slice(0, 6)}`,
    });
    const { class: klass } = (await created.json()) as { class: { id: string } };
    await page.goto(`/teacher/classes/${klass.id}`);
    await page.getByRole('tab', { name: /Subjects/ }).click();
    await page.getByLabel('New subject').fill('Acids');
    await page.getByRole('button', { name: 'Add subject' }).click();
    const list = page.getByTestId('subject-list');
    await expect(list).toContainText('Acids');

    await page.getByRole('button', { name: 'Remove subject Acids' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remove the subject “Acids”?' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(list).toContainText('Acids');

    await page.getByRole('button', { name: 'Remove subject Acids' }).click();
    await dialog.getByRole('button', { name: 'Remove subject' }).click();
    await expect(page.getByText('Subject “Acids” removed')).toBeVisible();
    await expect(list).toHaveCount(0);
  });
});

/** Every dashboard page of each role, at phone and tablet sizes (S12-6 smoke run). */
const PAGES: Record<'teacher' | 'student' | 'admin', string[]> = {
  teacher: [
    '',
    'classes',
    'students',
    'assignments',
    'quizzes',
    'attendance',
    'materials',
    'results',
    'live-classes',
  ],
  student: [
    '',
    'classes',
    'subjects',
    'materials',
    'assignments',
    'quizzes',
    'results',
    'attendance',
    'live-classes',
  ],
  admin: [
    '',
    'users',
    'teachers',
    'students',
    'schools',
    'classes',
    'reports',
    'settings',
    'audit-logs',
  ],
};

async function signedInOn(browser: Browser, device: string, email: string) {
  const context = await browser.newContext({ ...devices[device] });
  const page = await context.newPage();
  await signInAs(page, { email, name: 'E2E Smoke' });
  return { context, page };
}

/** Nothing sticks out sideways (no horizontal scrolling of the whole page). */
async function expectNoSidewaysScroll(page: Page, where: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${where} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
}

for (const device of ['Pixel 7', 'Galaxy Tab S4']) {
  test(`S12-6 smoke: every dashboard page fits a ${device} screen`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { adminEmail, teacherEmail, studentEmail } = fixtures();
    const emails = { teacher: teacherEmail, student: studentEmail, admin: adminEmail };
    for (const role of ['teacher', 'student', 'admin'] as const) {
      const { context, page } = await signedInOn(browser, device, emails[role]);
      for (const slug of PAGES[role]) {
        const path = `/${role}${slug ? `/${slug}` : ''}`;
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expect(page.getByText('Something went wrong')).toHaveCount(0);
        await expectNoSidewaysScroll(page, `${path} on ${device}`);
      }
      // The menu opens on a small screen and leads to another page.
      await page.goto(`/${role}`);
      const nav = page.getByTestId('dashboard-nav');
      if (!(await nav.isVisible())) {
        await page.getByRole('button', { name: 'Toggle navigation' }).click();
      }
      await expect(nav).toBeVisible();
      await context.close();
    }
  });
}
