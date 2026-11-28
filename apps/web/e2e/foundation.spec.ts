import { expect, test } from '@playwright/test';

test.describe('Sprint 1 foundation', () => {
  test('home page shows Dhiyora with web, API and database connected', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Dhiyora' })).toBeVisible();
    await expect(page.getByTestId('status-web')).toHaveText('Connected');
    await expect(page.getByTestId('status-api')).toHaveText('Connected');
    await expect(page.getByTestId('status-database')).toHaveText('Connected');
  });

  test('web app forwards /api/health to the API', async ({ request }) => {
    const response = await request.get('/api/health');
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { service: string; checks: { database: string } };
    expect(body.service).toBe('dhiyora-api');
    expect(body.checks.database).toBe('up');
  });
});
