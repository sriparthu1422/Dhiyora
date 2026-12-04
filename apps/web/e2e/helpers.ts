import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CSRF_HEADER } from '@dhiyora/types';
import { type APIResponse, expect, type Page } from '@playwright/test';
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
