import { expect, test } from '@playwright/test';
import { apiPost, fixtures, signInAs, testIdentity } from './helpers';

test.describe('Sprint 4 — onboarding, roles and profile', () => {
  test('a new user can request teacher access with the school code', async ({ page }) => {
    const { school } = fixtures();
    await signInAs(page, testIdentity('user'));
    await page.goto('/onboarding');

    await page.getByLabel('School code').fill('no-such-school');
    await page.getByRole('button', { name: 'Request teacher access' }).click();
    await expect(page.locator('form').getByRole('alert')).toHaveText(
      'No school was found with this code',
    );

    await page.getByLabel('School code').fill(school.code.toUpperCase());
    await page.getByLabel('Message (optional)').fill('I teach science.');
    await page.getByRole('button', { name: 'Request teacher access' }).click();
    await expect(page.locator('form').getByRole('status')).toContainText('Request sent');
    await expect(page.getByTestId('access-request')).toContainText(
      `Teacher access — ${school.name}`,
    );
    await expect(page.getByTestId('access-request')).toContainText('pending');
  });

  test('an invited teacher accepts the invitation and gets access to the school', async ({
    browser,
  }) => {
    const { adminEmail, school } = fixtures();
    const teacher = testIdentity('teacher');

    // The platform admin invites the teacher (the admin screens arrive in Sprint 6).
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await signInAs(adminPage, { email: adminEmail, name: 'E2E Platform Admin' });
    const invite = await apiPost(adminPage, `/schools/${school.id}/invitations`, {
      email: teacher.email,
      role: 'TEACHER',
    });
    expect(invite.status()).toBe(201);
    await adminContext.close();

    // The teacher signs in, sees the invitation on the onboarding page and accepts it.
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInAs(page, teacher);
    await page.goto('/');
    await expect(page).toHaveURL(/\/onboarding$/);
    const invitation = page.getByTestId('invitation');
    await expect(invitation).toContainText(`${school.name} — Teacher`);
    await expect(invitation).toContainText('Invited by E2E Platform Admin');

    await invitation.getByRole('button', { name: 'Accept' }).click();
    // With the TEACHER role, the user now lands on the teacher dashboard.
    await expect(page).toHaveURL(/\/teacher$/);
    await expect(page.getByRole('heading', { name: 'Teacher dashboard' })).toBeVisible();
    await context.close();
  });

  test('USER-01: a teacher edits and saves their profile', async ({ browser }) => {
    const { adminEmail, school } = fixtures();
    const teacher = testIdentity('teacher');

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await signInAs(adminPage, { email: adminEmail, name: 'E2E Platform Admin' });
    await apiPost(adminPage, `/schools/${school.id}/invitations`, {
      email: teacher.email,
      role: 'TEACHER',
    });
    await adminContext.close();

    const context = await browser.newContext();
    const page = await context.newPage();
    await signInAs(page, teacher);
    const invitations = (await (await page.request.get('/api/me/invitations')).json()) as {
      invitations: { id: string }[];
    };
    await apiPost(page, `/me/invitations/${invitations.invitations[0]!.id}/accept`);

    await page.goto('/');
    await expect(page).toHaveURL(/\/teacher$/);
    await page.getByTestId('user-menu').click();
    await page.getByRole('menuitem', { name: 'Your profile' }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await page.getByLabel('Display name').fill('Asha Rao');
    await page.getByLabel('Title').fill('Head of Science');
    await page.getByLabel('Bio').fill('Teaches physics and chemistry.');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.locator('form').getByRole('status')).toHaveText('Profile saved.');

    await page.reload();
    await expect(page.getByLabel('Display name')).toHaveValue('Asha Rao');
    await expect(page.getByLabel('Title')).toHaveValue('Head of Science');
    await page.goto('/teacher');
    await expect(page.getByTestId('welcome')).toHaveText('Welcome back, Asha Rao.');
    await page.getByTestId('user-menu').click();
    await expect(page.getByTestId('user-name')).toHaveText('Asha Rao');
    await context.close();
  });

  test('a user with a role is sent from onboarding to their dashboard', async ({ page }) => {
    const { adminEmail } = fixtures();
    await signInAs(page, { email: adminEmail, name: 'E2E Platform Admin' });
    await page.goto('/onboarding');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: 'Administrator dashboard' })).toBeVisible();
  });
});
