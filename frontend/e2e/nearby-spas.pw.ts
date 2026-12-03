import { expect, test } from '@playwright/test';

/** Spas near you lists bookable Nirvana spas by distance, and never asks Google. */
test('spas near you searches the catalogue by distance and widens the circle when it is empty', async ({ page }) => {
  const radii: string[] = [];
  const google: string[] = [];
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'prompt' }) } });
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (ok: PositionCallback) =>
      ok({ coords: { latitude: 12.97, longitude: 77.64, accuracy: 30 } } as GeolocationPosition) } });
  });
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (/discovery\/(nearby|search|status)/.test(url.pathname)) google.push(url.pathname);
    if (url.pathname === '/api/spas/search' && url.searchParams.get('sort') === 'distance') {
      expect(url.searchParams.get('centerLat')).toBe('12.97');
      expect(url.searchParams.get('centerLon')).toBe('77.64');
      const radius = url.searchParams.get('radiusKm')!;
      radii.push(radius);
      const rows = radius === '15' ? [{ id: 11, name: 'Indiranagar Calm', city: 'Bengaluru', distanceKm: 8.4, bookingMode: 'INSTANT' }] : [];
      return route.fulfill({ json: { content: rows, page: 0, totalElements: rows.length, totalPages: 1 } });
    }
    if (url.pathname === '/api/spas/search') return route.fulfill({ json: { content: [], page: 0, totalElements: 0, totalPages: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto('/');
  const nearby = page.locator('section#nearby');
  // Nothing is looked up until the visitor asks.
  await expect(nearby.getByRole('button', { name: 'Show spas near me' })).toBeVisible();
  expect(radii).toEqual([]);

  await nearby.getByRole('button', { name: 'Show spas near me' }).click();
  await expect(nearby.getByRole('heading', { name: 'Indiranagar Calm' })).toBeVisible();
  await expect(nearby).toContainText('No spas within 5 km yet, so here are the nearest within 15 km.');
  await expect(nearby).toContainText('8.4 km');
  expect(radii).toEqual(['5', '15']);
  expect(google).toEqual([]);
});
