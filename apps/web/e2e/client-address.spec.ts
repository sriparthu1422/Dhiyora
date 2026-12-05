import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiPost, fixtures, signInAs } from './helpers';

test.describe('Client address (security)', () => {
  test('an address the browser makes up in X-Forwarded-For is ignored', async ({ browser }) => {
    // Every request from this browser claims to come from 10.9.9.9.
    const context = await browser.newContext({
      extraHTTPHeaders: { 'X-Forwarded-For': '10.9.9.9' },
    });
    const page = await context.newPage();
    const { adminEmail } = fixtures();
    await signInAs(page, { email: adminEmail, name: 'E2E Admin' });

    // An audited action: the audit entry keeps the address the request came from.
    const id = randomUUID().slice(0, 6);
    const created = await apiPost(page, '/schools', {
      name: `Address School ${id}`,
      code: `address-${id}`,
    });
    expect(created.status()).toBe(201);
    const { id: schoolId } = (await created.json()) as { id: string };

    const response = await page.request.get(`/api/audit-logs?schoolId=${schoolId}`);
    expect(response.status()).toBe(200);
    const { entries } = (await response.json()) as { entries: { ipAddress: string | null }[] };
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      // The address that really connected (the web server on this machine), not the made-up one.
      expect(entry.ipAddress).not.toContain('10.9.9.9');
      expect(entry.ipAddress).toMatch(/^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/);
    }

    await context.close();
  });
});
