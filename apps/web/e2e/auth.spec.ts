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

  test('AUTH-01/02: a new user signs in and, without a role yet, reaches onboarding', async ({
    page,
  }) => {
    const user = testIdentity('user');
    await signInAs(page, user);
    await page.goto('/');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole('heading', { name: `Welcome, ${user.name}` })).toBeVisible();
    await expect(page.getByText(user.email).first()).toBeVisible();
    await expect(page.getByTestId('no-invitations')).toBeVisible();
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
    await page.goto('/onboarding');
    await expect(page.getByTestId('no-invitations')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });
});
