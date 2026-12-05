import { expect, test } from '@playwright/test';

test.describe('System status (public)', () => {
  test('status page shows web, API, database and background jobs connected', async ({ page }) => {
    await page.goto('/status');
    await expect(page.getByRole('heading', { level: 1, name: 'System status' })).toBeVisible();
    await expect(page.getByTestId('status-web')).toHaveText('Connected');
    await expect(page.getByTestId('status-api')).toHaveText('Connected');
    await expect(page.getByTestId('status-database')).toHaveText('Connected');
    await expect(page.getByTestId('status-jobs')).toHaveText('Connected');
  });

  test('web app forwards /api/health to the API', async ({ request }) => {
    const response = await request.get('/api/health');
    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      service: string;
      checks: { database: string; redis: string };
    };
    expect(body.service).toBe('dhiyora-api');
    expect(body.checks.database).toBe('up');
    expect(body.checks.redis).toBe('up');
  });
});
