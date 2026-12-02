import { expect, test } from '@playwright/test';
import type { PhotoPrefetchStatus } from '../src/pages/Staff/GooglePhotoPrefetchPanel';

test('preview uses the server queue and import requires the current count', async ({ page }) => {
  const imports: unknown[] = [];
  const user = { userId: 7, username: 'qa@example.test', roles: ['ROLE_PLATFORM_ADMIN'] };
  await page.addInitScript(() => localStorage.setItem('nirvana_session_present', 'fixture'));
  await page.route('**/api/**', route => {
    switch (new URL(route.request().url()).pathname) {
      case '/api/auth/browser-session': return route.fulfill({ json: { ...user, accessToken: 'fixture' } });
      case '/api/auth/me': return route.fulfill({ json: user });
      case '/api/admin/google-data': return route.fulfill({ json: {
        running: false, configured: true, creditFloor: 10000, autoOnboard: false, pagesPlanned: 0, spasWithListing: 0
      } });
      case '/api/admin/google-data/cities': return route.fulfill({ json: [] });
      case '/api/admin/google-data/photos': return route.fulfill({ json: {
        configured: true, running: false, cities: ['Gurugram'], workers: 2, busyWorkers: 0, creditFloor: 10000,
        spasInScope: 0, spasDone: 0, spasWaiting: 0, spasFailed: 0, spasNotFound: 0, photosStored: 0,
        serving: { days: 30, storedLists: 0, googleLists: 0, storedImages: 0, googleImages: 0, storedShare: 0 }
      } satisfies PhotoPrefetchStatus });
      case '/api/admin/google-data/preview': {
        const { radiusKm } = route.request().postDataJSON();
        return route.fulfill({ json: { name: 'Gurugram', radiusKm: radiusKm ?? 10, areaKm: 4,
          areas: radiusKm ? 1 : 29, pagesQueued: radiusKm ? 2 : 58, needsLookup: false } });
      }
      case '/api/admin/google-data/import':
        imports.push(route.request().postDataJSON());
        return route.fulfill({ json: { name: 'Gurugram', pagesQueued: 2 } });
      default: return route.fulfill({ json: {} });
    }
  });
  await page.goto('/admin/featured-spas');
  await page.locator('summary:visible').filter({ hasText: /^Admin$/ }).first().click();
  await page.getByRole('link', { name: 'Google data collector' }).click();
  const document = await page.reload();
  expect(document?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Google data', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Spa photos', exact: true })).toBeVisible();
  await page.getByLabel('City or area', { exact: true }).fill('Gurgaon');
  await page.getByRole('button', { name: 'Preview searches' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gurugram' })).toContainText('58 searches to queue · 580 search credits');
  await page.getByLabel('Search out to (km)').fill('1');
  await expect(page.getByRole('button', { name: 'Confirm import' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview searches' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gurugram' })).toContainText('2 searches to queue · 20 search credits');
  expect(imports).toHaveLength(0);
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gurugram' })).toContainText('2 searches queued for this import');
  expect(imports).toEqual([expect.objectContaining({ city: 'Gurgaon', radiusKm: 1, areaKm: 4, expectedPages: 2 })]);
});
