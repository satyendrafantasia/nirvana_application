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

/** The "Discover nearby" page lists only Nirvana spas, works signed out and never asks Google. */
test('discover nearby searches only the catalogue, by the chosen distance, with more pages', async ({ page }) => {
  const calls: { radius: string; page: string }[] = [];
  const google: string[] = [];
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (ok: PositionCallback) =>
      ok({ coords: { latitude: 12.97, longitude: 77.64, accuracy: 30 } } as GeolocationPosition) } });
  });
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/discovery/')) google.push(url.pathname);
    if (url.pathname === '/api/spas/search' && url.searchParams.get('sort') === 'distance') {
      expect(url.searchParams.get('centerLat')).toBe('12.97');
      const call = { radius: url.searchParams.get('radiusKm')!, page: url.searchParams.get('page')! };
      calls.push(call);
      if (call.radius === '10') return route.fulfill({ json: { content: [], page: 0, totalElements: 0, totalPages: 0 } });
      const n = call.page === '0' ? 1 : 2;
      return route.fulfill({ json: {
        content: [{ id: 20 + n, name: `Calm ${n}`, city: 'Bengaluru', distanceKm: 11 + n }], page: Number(call.page), totalElements: 2, totalPages: 2
      } });
    }
    if (url.pathname === '/api/spas/search-options') return route.fulfill({ json: { cities: [], treatments: [] } });
    return route.fulfill({ json: [] });
  });

  await page.goto('/discover');
  await expect(page.getByRole('heading', { level: 1, name: 'Discover spas around you' })).toBeVisible();
  await expect(page.getByText('Google', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show spas near me' }).click();
  const results = page.getByRole('region', { name: 'Spas near you' });
  await expect(results).toContainText('No Nirvana spas within 10 km of you yet.');
  await results.getByRole('button', { name: 'Look further' }).click();
  await expect(results.getByRole('heading', { name: 'Calm 1' })).toBeVisible();
  await expect(results).toContainText('2 spas within 25 km, nearest first.');
  await results.getByRole('button', { name: 'Show more spas' }).click();
  await expect(results.getByRole('heading', { name: 'Calm 2' })).toBeVisible();
  await expect(results.getByRole('button', { name: 'Show more spas' })).toHaveCount(0);
  expect(calls).toEqual([{ radius: '10', page: '0' }, { radius: '25', page: '0' }, { radius: '25', page: '1' }]);
  expect(google).toEqual([]);
});
