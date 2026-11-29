import { SESSION_COOKIE } from '@dhiyora/types';
import { expect, test } from '@playwright/test';
import { signInAs, testIdentity } from './helpers';

test.describe('Sprint 3 — Google authentication', () => {
  test('AUTH-03: a signed-out visitor is sent to the login page', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to Dhiyora' })).toBeVisible();
    await expect(page.getByText('Dhiyora', { exact: true })).toBeVisible();
    await expect(page.getByTestId('google-sign-in-button')).toBeAttached();
  });

  test('AUTH-03: a deep link is kept so the user returns after signing in', async ({ page }) => {
    await page.goto('/teacher/classes?tab=2');
    await expect(page).toHaveURL(/\/login\?next=%2Fteacher%2Fclasses%3Ftab%3D2$/);
  });

  test('AUTH-03: protected API calls without a session are rejected', async ({ request }) => {
    expect((await request.get('/api/auth/me')).status()).toBe(401);
  });

  test('AUTH-01: a teacher signs in and reaches the signed-in area', async ({ page }) => {
    const teacher = testIdentity('teacher');
    await signInAs(page, teacher);
    await page.goto('/');
    await expect(page.getByTestId('user-name')).toHaveText(teacher.name);
    await expect(page.getByTestId('user-email')).toHaveText(teacher.email);
    await expect(page.getByTestId('user-roles')).toHaveText('No role assigned yet');
  });

  test('AUTH-02: a student signs in and sees only their own account', async ({ page }) => {
    const student = testIdentity('student');
    await signInAs(page, student);
    await page.goto('/');
    await expect(page.getByTestId('user-email')).toHaveText(student.email);
  });

  test('the session cookie is HttpOnly and SameSite=Lax', async ({ page, context }) => {
    await signInAs(page, testIdentity('teacher'));
    await page.goto('/');
    const cookie = (await context.cookies()).find((c) => c.name === SESSION_COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    // Not readable by page JavaScript.
    expect(await page.evaluate(() => document.cookie)).not.toContain(SESSION_COOKIE);
  });

  test('AUTH-05: after signing out, protected pages and APIs are no longer reachable', async ({
    page,
  }) => {
    await signInAs(page, testIdentity('teacher'));
    await page.goto('/');
    await expect(page.getByTestId('user-name')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });
});
