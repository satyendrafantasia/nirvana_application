import { expect, test, type Page } from '@playwright/test';

async function fixtures(page: Page, roles: string[] = []) {
  let featured = false;
  const requestedCities: string[] = [];
  if (roles.length) await page.addInitScript(() => localStorage.setItem('nirvana_session_present', 'fixture'));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const user = { userId: 7, username: 'qa@example.test', roles };
    const spa = { id: 3, name: 'Lotus Spa', city: 'Pune', featured };
    switch (url.pathname) {
      case '/api/auth/browser-session': return route.fulfill({ json: { ...user, accessToken: 'fixture' } });
      case '/api/auth/me': return route.fulfill({ json: user });
      case '/api/me/account': return route.fulfill({ json: { homeCity: 'Kanpur' } });
      case '/api/spas/search-options': return route.fulfill({ json: { cities: [{ name: 'Pune', spas: 1 }], treatments: [] } });
      case '/api/public/discovery/catalogue-city': return route.fulfill({ json: { city: 'Pune' } });
      case '/api/spas/search': {
        const city = url.searchParams.get('city') || '';
        requestedCities.push(city);
        const rows = city === 'Pune' ? [spa] : city === 'Kanpur' ? [{ id: 4, city, name: 'Kanpur Wellness', featured: true }] :
          [{ id: 5, name: 'Garden Retreat', city: 'Jaipur', featured: true }, { ...spa, featured: false }];
        return route.fulfill({ json: { content: rows, page: 0, totalElements: rows.length, totalPages: 1 } });
      }
      case '/api/admin/featured-spas/3':
        expect(route.request().method()).toBe('PUT');
        expect(route.request().postDataJSON().city).toBe('Pune');
        featured = route.request().postDataJSON().featured;
        return route.fulfill({ status: 204 });
      default: return route.fulfill({ json: {} });
    }
  });
  return requestedCities;
}

test('a visitor without location sees real featured cards without entering a city', async ({ page }) => {
  await fixtures(page);
  await page.goto('/');
  const section = page.locator('section[aria-labelledby=featured-heading]');
  await expect(section.getByRole('heading', { name: 'Featured spas across India' })).toBeVisible();
  await expect(section.getByRole('heading', { name: 'Garden Retreat' })).toBeVisible();
  await expect(section.locator('article')).toHaveCount(1);
  await expect(section.locator('form, input')).toHaveCount(0);
});

test('registration city is used automatically when live location cannot be resolved', async ({ page }) => {
  await fixtures(page, ['ROLE_USER']);
  await page.route('**/api/public/discovery/catalogue-city', r => r.fulfill({ json: {city: null} }));
  await grantTestLocation(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Featured spas in Kanpur' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kanpur Wellness' })).toBeVisible();
});

async function grantTestLocation(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'granted' }) } });
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (ok: PositionCallback) =>
      ok({ coords: { latitude: 18.5, longitude: 73.8, accuracy: 30 } } as GeolocationPosition) } });
  });
}

test('granted location automatically overrides the account city and unfeatured local spas are labeled accurately', async ({ page }) => {
  await fixtures(page, ['ROLE_USER']);
  await grantTestLocation(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Explore spas in Pune' })).toBeVisible();
  // Spas near you also lists it, from the same location, so look inside the featured section.
  await expect(page.locator('section[aria-labelledby=featured-heading]').getByRole('heading', { name: 'Lotus Spa' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse all spas in Pune' })).toHaveAttribute('href', '/spas?city=Pune');
});

test('a city with no listings falls back to featured spas across India', async ({ page }) => {
  await fixtures(page, ['ROLE_USER']);
  await page.route('**/api/spas/search?*city=Kanpur*', r => r.fulfill({ json: {content: []} }));
  const localResponse = page.waitForResponse(r => new URL(r.url()).searchParams.get('city') === 'Kanpur');
  await page.goto('/');
  await localResponse;
  await expect(page.getByRole('heading', { name: 'Featured spas across India' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Garden Retreat' })).toBeVisible();
});

test('admin can feature and unfeature a spa from the city list', async ({ page }) => {
  await fixtures(page, ['ROLE_ADMIN']);
  await page.goto('/admin/featured-spas');
  await page.getByLabel('City', { exact: false }).fill('Pune');
  await page.getByRole('button', { name: 'Find spas' }).click();
  await page.getByRole('button', { name: 'Feature Lotus Spa' }).click();
  await page.getByRole('button', { name: 'Remove feature from Lotus Spa' }).click();
  await expect(page.getByRole('button', { name: 'Feature Lotus Spa' })).toBeVisible();
});
