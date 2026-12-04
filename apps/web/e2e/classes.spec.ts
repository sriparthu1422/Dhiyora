import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { apiPost, fixtures, signInAs, testIdentity } from './helpers';

/** A signed-in browser of its own (separate cookies), closed by the caller. */
async function browserAs(browser: Browser, identity: { email: string; name: string }) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, identity);
  return { context, page };
}

/** The fixture teacher creates a class through the UI and returns its page URL and code. */
async function createClassInUi(page: Page, name: string) {
  await page.goto('/teacher/classes');
  await page.getByRole('button', { name: 'Create class' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Create a class' });
  await dialog.getByLabel('Class name').fill(name);
  await dialog.getByLabel('Description (optional)').fill('Created by an end-to-end test');
  await dialog.getByRole('button', { name: 'Create class' }).click();
  await expect(page).toHaveURL(/\/teacher\/classes\/[a-z0-9]+$/);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const code = (await page.getByTestId('class-code').innerText()).trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  return { url: page.url(), code };
}

test.describe('Sprint 6 — school and class management', () => {
  test('CLS-01/02/03: a teacher creates a class; a new student joins with the code after approval', async ({
    browser,
  }) => {
    const { teacherEmail } = fixtures();
    const className = `Physics ${randomUUID().slice(0, 6)}`;
    const teacher = await browserAs(browser, { email: teacherEmail, name: 'E2E Teacher' });
    const { url, code } = await createClassInUi(teacher.page, className);

    // The teacher adds a subject.
    await teacher.page.getByRole('tab', { name: /Subjects/ }).click();
    await teacher.page.getByLabel('New subject').fill('Mechanics');
    await teacher.page.getByRole('button', { name: 'Add subject' }).click();
    await expect(teacher.page.getByTestId('subject-list')).toContainText('Mechanics');

    // A student who is new to the school enters the code on the onboarding page.
    const studentIdentity = testIdentity('student');
    const student = await browserAs(browser, studentIdentity);
    await student.page.goto('/');
    await expect(student.page).toHaveURL(/\/onboarding$/);
    await student.page.getByLabel('Class code').fill(code.toLowerCase());
    await student.page.getByRole('button', { name: 'Join class' }).click();
    const request = student.page.getByTestId('my-request');
    await expect(request).toContainText(className);
    await expect(request).toContainText('Waiting for approval');

    // The teacher approves the request.
    await teacher.page.goto(url);
    await teacher.page.getByRole('tab', { name: /Requests/ }).click();
    const pending = teacher.page
      .getByTestId('join-request')
      .filter({ hasText: studentIdentity.email });
    await pending.getByRole('button', { name: 'Approve' }).click();
    await expect(pending).toHaveCount(0);
    await teacher.page.getByRole('tab', { name: /Students/ }).click();
    await expect(teacher.page.getByTestId('student-table')).toContainText(studentIdentity.email);

    // The student now has the student role and sees the class and its subject.
    await student.page.goto('/');
    await expect(student.page).toHaveURL(/\/student$/);
    await student.page.goto('/student/classes');
    await student.page
      .getByTestId('my-classes')
      .getByRole('link', { name: new RegExp(className) })
      .click();
    await expect(student.page.getByRole('heading', { level: 1, name: className })).toBeVisible();
    await expect(student.page.getByTestId('class-subjects')).toContainText('Mechanics');
    // Students never see the class code.
    await expect(student.page.getByText(code)).toHaveCount(0);

    await teacher.context.close();
    await student.context.close();
  });

  test('CLS-04: an invalid code is rejected with a clear message', async ({ page }) => {
    await signInAs(page, testIdentity('student'));
    await page.goto('/onboarding');
    await page.getByLabel('Class code').fill('abc');
    await page.getByRole('button', { name: 'Join class' }).click();
    await expect(page.getByText('Enter the 8-character class code')).toBeVisible();

    await page.getByLabel('Class code').fill('ZZZZ-ZZZZ');
    await page.getByRole('button', { name: 'Join class' }).click();
    await expect(page.getByTestId('join-class').getByRole('alert')).toHaveText(
      'This class code is not valid. Check it with your teacher.',
    );
  });

  test('a teacher invites a student by email; the student accepts and joins the class', async ({
    browser,
  }) => {
    const { teacherEmail } = fixtures();
    const className = `Chemistry ${randomUUID().slice(0, 6)}`;
    const teacher = await browserAs(browser, { email: teacherEmail, name: 'E2E Teacher' });
    await createClassInUi(teacher.page, className);
    const studentIdentity = testIdentity('student');
    await teacher.page.getByRole('tab', { name: /Students/ }).click();
    await teacher.page.getByLabel('Student’s Google email').fill(studentIdentity.email);
    await teacher.page.getByRole('button', { name: 'Invite', exact: true }).click();
    await expect(teacher.page.getByTestId('class-invitations')).toContainText(
      studentIdentity.email,
    );

    const student = await browserAs(browser, studentIdentity);
    await student.page.goto('/onboarding');
    const invitation = student.page.getByTestId('invitation');
    await expect(invitation).toContainText(`${className} (E2E School) — Student`);
    await invitation.getByRole('button', { name: 'Accept' }).click();
    await expect(student.page).toHaveURL(/\/student$/);
    await student.page.goto('/student/classes');
    await expect(student.page.getByTestId('my-classes')).toContainText(className);

    await teacher.context.close();
    await student.context.close();
  });

  test('SCH-01: the platform administrator creates a school and invites its first teacher', async ({
    page,
  }) => {
    const { adminEmail } = fixtures();
    const suffix = randomUUID().slice(0, 6);
    await signInAs(page, { email: adminEmail, name: 'E2E Platform Admin' });
    await page.goto('/admin/schools');
    await page.getByLabel('School name').fill(`Riverside ${suffix}`);
    await page.getByLabel('School code').fill(`riverside-${suffix}`);
    await page.getByRole('button', { name: 'Create school' }).click();
    await expect(page.getByTestId('school-table')).toContainText(`Riverside ${suffix}`);
    await expect(page.getByTestId('school-table')).toContainText(`riverside-${suffix}`);

    await page.goto('/admin/teachers');
    await page.getByTestId('school-picker').click();
    await page.getByRole('option', { name: `Riverside ${suffix}` }).click();
    const teacherEmail = `head-${suffix}@school.test`;
    await page.getByLabel('Google email').fill(teacherEmail);
    await page.getByRole('button', { name: 'Invite' }).click();
    await expect(page.getByTestId('school-invitations')).toContainText(teacherEmail);
  });

  test('CLS-05: a teacher from another school cannot open the class', async ({ browser }) => {
    const { teacherEmail, adminEmail } = fixtures();
    const className = `Biology ${randomUUID().slice(0, 6)}`;
    const teacher = await browserAs(browser, { email: teacherEmail, name: 'E2E Teacher' });
    const { url } = await createClassInUi(teacher.page, className);
    await teacher.context.close();

    // A teacher of a different school (created and invited through the API).
    const suffix = randomUUID().slice(0, 6);
    const admin = await browserAs(browser, { email: adminEmail, name: 'E2E Platform Admin' });
    const school = await apiPost(admin.page, '/schools', {
      name: `Other ${suffix}`,
      code: `other-${suffix}`,
    });
    expect(school.status()).toBe(201);
    const { id: otherSchoolId } = (await school.json()) as { id: string };
    const outsider = testIdentity('teacher');
    const invite = await apiPost(admin.page, `/schools/${otherSchoolId}/invitations`, {
      email: outsider.email,
      role: 'TEACHER',
    });
    expect(invite.status()).toBe(201);
    await admin.context.close();

    const other = await browserAs(browser, outsider);
    const invitations = (await (await other.page.request.get('/api/me/invitations')).json()) as {
      invitations: { id: string }[];
    };
    await apiPost(other.page, `/me/invitations/${invitations.invitations[0]!.id}/accept`);
    await other.page.goto(new URL(url).pathname);
    await expect(other.page.getByRole('heading', { name: 'Class not found' })).toBeVisible();
    await expect(other.page.getByText(className)).toHaveCount(0);
    await other.context.close();
  });

  test('the school administrator sees the school’s classes', async ({ browser }) => {
    const { teacherEmail, adminEmail } = fixtures();
    const className = `History ${randomUUID().slice(0, 6)}`;
    const teacher = await browserAs(browser, { email: teacherEmail, name: 'E2E Teacher' });
    await createClassInUi(teacher.page, className);
    await teacher.context.close();

    const admin = await browserAs(browser, { email: adminEmail, name: 'E2E Platform Admin' });
    await admin.page.goto('/admin/classes');
    await admin.page.getByTestId('school-picker').click();
    await admin.page.getByRole('option', { name: 'E2E School' }).click();
    await expect(admin.page.getByTestId('school-classes')).toContainText(className);
    await admin.context.close();
  });
});
