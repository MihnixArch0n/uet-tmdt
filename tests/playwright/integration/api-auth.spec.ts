import { expect, test } from '@playwright/test';

test.describe('AI auth endpoints and hidden access UI (mock mode)', () => {
  test('GET /api/auth/session returns open mock session with no-store header', async ({
    request,
  }) => {
    const res = await request.get('/api/auth/session');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    const body = (await res.json()) as {
      mode?: string;
      authRequired?: boolean;
      authenticated?: boolean;
    };
    expect(body.mode).toBe('mock');
    expect(body.authRequired).toBe(false);
    expect(body.authenticated).toBe(true);
  });

  test('/unlock returns 200 with noindex,nofollow robots meta and renders access panel', async ({
    page,
  }) => {
    const res = await page.goto('/unlock');
    expect(res?.status()).toBe(200);

    const robotsContent = await page
      .locator('meta[name="robots"]')
      .getAttribute('content');
    expect(robotsContent).toMatch(/noindex/i);
    expect(robotsContent).toMatch(/nofollow/i);

    await expect(page.getByTestId('ai-access-panel')).toBeVisible({
      timeout: 10_000,
    });
  });

  test('/ has no visible link to /unlock and hides auth modal until Ctrl+Shift+L', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('header')).toBeVisible({ timeout: 10_000 });

    await expect(page.locator('a[href="/unlock"]')).toHaveCount(0);
    await expect(page.getByTestId('hidden-auth-modal')).toHaveCount(0);

    await page.keyboard.press('Control+Shift+L');
    const modal = page.getByTestId('hidden-auth-modal');
    await expect(modal).toBeVisible({ timeout: 5_000 });
    await expect(modal.getByTestId('ai-access-panel')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('hidden-auth-modal')).toHaveCount(0);
  });
});
