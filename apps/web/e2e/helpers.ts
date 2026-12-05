import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CSRF_HEADER } from '@dhiyora/types';
import { type APIResponse, type Browser, expect, type Page } from '@playwright/test';
import { FIXTURES_FILE } from './global-setup';

/** Fixtures written by global-setup (test platform admin and test school). */
export function fixtures(): {
  adminEmail: string;
  teacherEmail: string;
  studentEmail: string;
  school: { id: string; code: string; name: string };
  otherSchool: { id: string; code: string; name: string };
} {
  return JSON.parse(readFileSync(FIXTURES_FILE, 'utf8')) as ReturnType<typeof fixtures>;
}

/** A unique test identity, so parallel tests never share an account. */
export function testIdentity(role: 'teacher' | 'student' | 'user') {
  const id = randomUUID().slice(0, 8);
  const label = role.charAt(0).toUpperCase() + role.slice(1);
  return { email: `${role}-${id}@school.test`, name: `${label} ${id}` };
}

async function csrfToken(page: Page): Promise<string> {
  const res = await page.request.get('/api/auth/csrf');
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { csrfToken: string }).csrfToken;
}

/** Calls a state-changing API endpoint as the page's signed-in user. */
export async function apiPost(page: Page, path: string, data?: object): Promise<APIResponse> {
  return page.request.post(`/api${path}`, {
    headers: { [CSRF_HEADER]: await csrfToken(page) },
    data: data ?? {},
  });
}

/**
 * Signs in through the API's test-only endpoint (AUTH_TEST_MODE), sharing the browser's cookies.
 * Automated tests never use Google's real sign-in.
 */
export async function signInAs(page: Page, identity: { email: string; name: string }) {
  const login = await apiPost(page, '/auth/test-login', identity);
  expect(login.status()).toBe(200);
}

/** A separate browser (own cookies) signed in as the identity. */
export async function browserAs(browser: Browser, identity: { email: string; name: string }) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, identity);
  return { context, page };
}

/** The fixture teacher creates a class; a new student joins with the code and is approved. */
export async function classWithStudent(browser: Browser) {
  const { teacherEmail } = fixtures();
  const className = `Geography ${randomUUID().slice(0, 6)}`;
  const teacher = await browserAs(browser, { email: teacherEmail, name: 'E2E Teacher' });
  await teacher.page.goto('/teacher/classes');
  await teacher.page.getByRole('button', { name: 'Create class' }).first().click();
  const dialog = teacher.page.getByRole('dialog', { name: 'Create a class' });
  await dialog.getByLabel('Class name').fill(className);
  await dialog.getByRole('button', { name: 'Create class' }).click();
  await expect(teacher.page).toHaveURL(/\/teacher\/classes\/[a-z0-9]+$/);
  const classUrl = teacher.page.url();
  const code = (await teacher.page.getByTestId('class-code').innerText()).trim();

  const studentIdentity = testIdentity('student');
  const student = await browserAs(browser, studentIdentity);
  await student.page.goto('/onboarding');
  await student.page.getByLabel('Class code').fill(code);
  await student.page.getByRole('button', { name: 'Join class' }).click();
  await expect(student.page.getByTestId('my-request')).toContainText('Waiting for approval');

  await teacher.page.reload();
  await teacher.page.getByRole('tab', { name: /Requests/ }).click();
  await teacher.page
    .getByTestId('join-request')
    .filter({ hasText: studentIdentity.email })
    .getByRole('button', { name: 'Approve' })
    .click();
  await expect(teacher.page.getByTestId('join-request')).toHaveCount(0);
  return { teacher, student, studentIdentity, className, classUrl };
}

/**
 * Like `classWithStudent`, but the student is invited by email and accepts, without a class code.
 * Joining by code is limited to 10 a minute per address (it guards against guessing codes), and
 * every test browser shares one address, so journeys that don't test joining use this instead.
 */
export async function classWithInvitedStudent(browser: Browser) {
  const { teacherEmail, school } = fixtures();
  const className = `Geography ${randomUUID().slice(0, 6)}`;
  const teacher = await browserAs(browser, { email: teacherEmail, name: 'E2E Teacher' });
  const created = await apiPost(teacher.page, `/schools/${school.id}/classes`, {
    name: className,
  });
  expect(created.status()).toBe(201);
  const { class: klass } = (await created.json()) as { class: { id: string } };

  const studentIdentity = testIdentity('student');
  const invited = await apiPost(teacher.page, `/classes/${klass.id}/invitations`, {
    email: studentIdentity.email,
  });
  expect(invited.status()).toBe(201);
  const student = await browserAs(browser, studentIdentity);
  const mine = (await (await student.page.request.get('/api/me/invitations')).json()) as {
    invitations: { id: string }[];
  };
  const accepted = await apiPost(student.page, `/me/invitations/${mine.invitations[0]!.id}/accept`);
  expect(accepted.status()).toBe(204);
  return { teacher, student, studentIdentity, className, classUrl: `/teacher/classes/${klass.id}` };
}
