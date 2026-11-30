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
      case '/api/spas/featured': {
        const city = url.searchParams.get('city') || '';
        requestedCities.push(city);
        return route.fulfill({ json: { content: city === 'Pune' ? [spa] : [] } });
      }
      case '/api/spas/search': return route.fulfill({ json: { content: [spa], page: 0, totalElements: 1, totalPages: 1 } });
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

test('unknown city has no nationwide fallback and visitors can switch cities', async ({ page }) => {
  const requests = await fixtures(page);
  await page.goto('/');
  await expect(page.getByText('Choose your city to see its featured spas.')).toBeVisible();
  expect(requests).toEqual([]);
  await page.getByLabel('Featured city').fill('Pune');
  await page.getByRole('button', { name: 'Show spas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lotus Spa' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse all spas in Pune' })).toHaveAttribute('href', '/spas?city=Pune');
  await page.getByLabel('Featured city').fill('Kanpur');
  await page.getByRole('button', { name: 'Show spas', exact: true }).click();
  await expect(page.getByText('No spas are featured in Kanpur yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lotus Spa' })).toHaveCount(0);
});

test('saved city is available until the guest chooses current location', async ({ page }) => {
  await fixtures(page, ['ROLE_USER']);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'prompt' }) } });
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (ok: PositionCallback) =>
      ok({ coords: { latitude: 18.5, longitude: 73.8, accuracy: 30 } } as GeolocationPosition) } });
  });
  await page.goto('/');
  await expect(page.getByText('Your saved home city')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Featured spas in Kanpur' })).toBeVisible();
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('Based on your current location')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Featured spas in Pune' })).toBeVisible();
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
