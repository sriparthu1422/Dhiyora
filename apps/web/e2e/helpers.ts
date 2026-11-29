import { randomUUID } from 'node:crypto';
import { CSRF_HEADER } from '@dhiyora/types';
import { expect, type Page } from '@playwright/test';

/** A unique test identity, so parallel tests never share an account. */
export function testIdentity(role: 'teacher' | 'student') {
  const id = randomUUID().slice(0, 8);
  return {
    email: `${role}-${id}@school.test`,
    name: `${role === 'teacher' ? 'Teacher' : 'Student'} ${id}`,
  };
}

/**
 * Signs in through the API's test-only endpoint (AUTH_TEST_MODE), sharing the browser's cookies.
 * Automated tests never use Google's real sign-in.
 */
export async function signInAs(page: Page, identity: { email: string; name: string }) {
  const csrf = await page.request.get('/api/auth/csrf');
  expect(csrf.ok()).toBe(true);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const login = await page.request.post('/api/auth/test-login', {
    headers: { [CSRF_HEADER]: csrfToken },
    data: identity,
  });
  expect(login.status()).toBe(200);
}
