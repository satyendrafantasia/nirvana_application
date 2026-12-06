import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test('owned packages show entitlement and resume the selected purchase at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(() => localStorage.setItem('nirvana_session_present', 'fixture'));
    const user = { userId: 7, username: 'guest@example.test', roles: ['ROLE_CUSTOMER'] };
    const gold = { subscriptionId: 39, packageId: 3, packageType: 'GOLD', status: 'PAYMENT_PENDING', remainingSessions: 0,
      sessions: 10, amountCents: 1000000, currency: 'INR', expiryDate: null };
    const purchases = [gold, { ...gold, subscriptionId: 40, packageType: 'SILVER', status: 'ACTIVE', remainingSessions: 4 },
      { ...gold, subscriptionId: 41, status: 'EXPIRED', expiryDate: '2026-08-10T00:00:00Z' }];
    let resumed = 0;
    await page.route(url => url.pathname.startsWith('/api/'), route => {
      switch (new URL(route.request().url()).pathname) {
        case '/api/auth/browser-session': return route.fulfill({ json: { ...user, accessToken: 'fixture' } });
        case '/api/auth/me': return route.fulfill({ json: user });
        case '/api/packages/mine': return route.fulfill({ json: purchases });
        case '/api/packages/mine/39/checkout':
          resumed++;
          gold.status = 'ACTIVE';
          gold.remainingSessions = 10;
          return route.fulfill({ json: { purchase: gold } });
        case '/api/packages/spas': return route.fulfill({ json: { total: 1, spas: [{ id: 9, name: 'Lotus Spa', packageIds: [3] }] } });
        default: return route.fulfill({ json: [] });
      }
    });
    await page.goto('/me/packages');
    const pending = page.locator('article').filter({ hasText: 'Purchase #39' });
    const active = page.locator('article').filter({ hasText: 'Purchase #40' });
    const expired = page.locator('article').filter({ hasText: 'Purchase #41' });
    await expect(pending.getByText('Payment pending')).toBeVisible();
    await expect(pending.getByText('Sessions included')).toBeVisible();
    await expect(pending.getByText('Sessions remaining')).toHaveCount(0);
    await expect(pending.getByText(/10,000/)).toBeVisible();
    await expect(expired.getByRole('button')).toHaveCount(0);
    await active.getByRole('button', { name: 'View spas' }).click();
    await expect(active.getByRole('link', { name: 'Lotus Spa' })).toHaveAttribute('href', '/spas/9');
    await expect(page.getByRole('link', { name: /Session history/ })).toHaveAttribute('href', '/features/package-history');
    await expect(page.getByRole('link', { name: /Packages from individual spas/ })).toHaveAttribute('href', '/features/spa-packages');
    await pending.getByRole('button', { name: 'Resume purchase' }).click();
    await expect(pending.getByText('Sessions remaining')).toBeVisible();
    await expect(pending.getByText('Active', { exact: true })).toBeVisible();
    expect(resumed).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
