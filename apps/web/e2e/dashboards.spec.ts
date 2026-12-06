import { expect, type Page, test } from '@playwright/test';
import { fixtures, signInAs } from './helpers';

async function signInAsFixture(page: Page, who: 'admin' | 'teacher' | 'student') {
  const f = fixtures();
  const email = { admin: f.adminEmail, teacher: f.teacherEmail, student: f.studentEmail }[who];
  await signInAs(page, { email, name: `E2E ${who}` });
}

test.describe('Sprint 5 — design system and role dashboards', () => {
  test('AUTH-01: a teacher signs in and reaches the teacher dashboard', async ({ page }) => {
    await signInAsFixture(page, 'teacher');
    await page.goto('/');
    await expect(page).toHaveURL(/\/teacher$/);
    await expect(page.getByRole('heading', { name: 'Teacher dashboard' })).toBeVisible();
    const nav = page.getByTestId('dashboard-nav');
    for (const item of [
      'Overview',
      'My classes',
      'Assignments',
      'Quizzes',
      'Live class schedule',
    ]) {
      await expect(nav.getByRole('link', { name: item })).toBeVisible();
    }
  });

  test('AUTH-02: a student signs in and reaches the student dashboard', async ({ page }) => {
    await signInAsFixture(page, 'student');
    await page.goto('/');
    await expect(page).toHaveURL(/\/student$/);
    await expect(page.getByRole('heading', { name: 'Student dashboard' })).toBeVisible();
    await expect(
      page.getByTestId('dashboard-nav').getByRole('link', { name: 'Class recordings' }),
    ).toBeVisible();
  });

  test('the platform admin reaches the administrator dashboard', async ({ page }) => {
    await signInAsFixture(page, 'admin');
    await page.goto('/');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(
      page.getByTestId('dashboard-nav').getByRole('link', { name: 'Audit logs' }),
    ).toBeVisible();
  });

  test('AUTH-04 (UI): each role sees only its own dashboard', async ({ browser }) => {
    const cases: ['teacher' | 'student', string][] = [
      ['student', '/teacher'],
      ['student', '/admin'],
      ['teacher', '/admin'],
      ['teacher', '/student'],
    ];
    for (const [who, path] of cases) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await signInAsFixture(page, who);
      await page.goto(path);
      await expect(
        page.getByRole('heading', { name: 'You don’t have access to this dashboard' }),
      ).toBeVisible();
      await expect(page.getByTestId('dashboard-nav')).toHaveCount(0);
      await context.close();
    }
  });

  test('sections not built yet show a clear empty state', async ({ page }) => {
    // Class recordings arrive in Sprint 19 (live classes were built in Sprint 13).
    await signInAsFixture(page, 'student');
    await page.goto('/student');
    const nav = page.getByTestId('dashboard-nav');
    await nav.getByRole('link', { name: 'Class recordings' }).click();
    await expect(page).toHaveURL(/\/student\/recordings$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Class recordings' })).toBeVisible();
    await expect(page.getByTestId('empty-state')).toContainText('arrives in Layer 2');
    await expect(nav.getByRole('link', { name: 'Class recordings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('an unknown section shows the not-found page and is not indexed', async ({ page }) => {
    // With Cache Components the prerendered shell is sent first (HTTP 200); Next.js then renders
    // the not-found UI and adds `noindex` (Next.js 16 docs: not-found.md, streaming.md).
    await signInAsFixture(page, 'teacher');
    await page.goto('/teacher/not-a-section');
    await expect(page.getByText('This page could not be found.')).toBeVisible();
    await expect(page.locator('meta[name="robots"][content="noindex"]').first()).toBeAttached();
  });

  test('the theme can be switched to dark and is remembered', async ({ page }) => {
    await signInAsFixture(page, 'teacher');
    await page.goto('/teacher');
    await page.getByTestId('theme-toggle').click();
    await page.getByRole('menuitemradio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await page.getByTestId('theme-toggle').click();
    await page.getByRole('menuitemradio', { name: 'Light' }).click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  });

  test('the logo is the text "Dhiyora" until the official logo is supplied', async ({ page }) => {
    await signInAsFixture(page, 'teacher');
    await page.goto('/teacher');
    await expect(page.locator('[data-slot="wordmark"]').first()).toHaveText('Dhiyora');
  });

  test('on a phone, the navigation opens from the menu button', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await signInAsFixture(page, 'teacher');
    await page.goto('/teacher');
    await expect(page.getByRole('heading', { name: 'Teacher dashboard' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Toggle navigation' }).click();
    const sheet = page.getByRole('dialog', { name: 'Navigation' });
    await expect(sheet.getByRole('link', { name: 'My classes' })).toBeVisible();
    await context.close();
  });

  test('keyboard users can reach the navigation and see the focus outline', async ({ page }) => {
    await signInAsFixture(page, 'teacher');
    await page.goto('/teacher');
    await expect(page.getByRole('heading', { name: 'Teacher dashboard' })).toBeVisible();
    // Press Tab like a keyboard user until focus reaches the sidebar navigation.
    let inNav = false;
    for (let i = 0; i < 20 && !inNav; i += 1) {
      await page.keyboard.press('Tab');
      inNav = await page.evaluate(
        () => !!document.activeElement?.closest('[data-testid="dashboard-nav"]'),
      );
    }
    expect(inNav).toBe(true);
    const focusStyle = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement!);
      return { outline: style.outlineStyle, shadow: style.boxShadow };
    });
    // A visible outline or a focus ring (box-shadow) must be drawn.
    expect(focusStyle.outline !== 'none' || focusStyle.shadow !== 'none').toBe(true);
  });
});
