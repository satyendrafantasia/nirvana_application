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
      case '/api/offers': return route.fulfill({ json: [] });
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
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Offers', exact: true }))
    .toHaveAttribute('href', '/offers?city=Pune');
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


test('the homepage Offers link follows the last city browsed in the same tab', async ({ page }) => {
  await fixtures(page);
  await page.route('**/api/spas/search?*', route => {
    const city = new URL(route.request().url()).searchParams.get('city');
    return route.fulfill({ json: { city: city === 'Sector 46, Gurgaon' ? 'Gurgaon' : city,
      content: [], page: 0, totalElements: 0, totalPages: 0 } });
  });
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const offers = nav.getByRole('link', { name: 'Offers', exact: true });
  for (const [area, city] of [['Sector 46, Gurgaon', 'Gurugram'], ['New Delhi', 'Delhi']]) {
    await page.goto('/spas?' + new URLSearchParams({ city: area }));
    await expect(offers).toHaveAttribute('href', '/offers?city=' + city);
    await nav.getByRole('link', { name: 'Home', exact: true }).click();
    await offers.click();
    await expect(page).toHaveURL(new RegExp('/offers\\?city=' + city + '$'));
    await expect(page.getByRole('heading', { name: 'Spa offers in ' + city, exact: true })).toBeVisible();
    await expect(page.getByLabel('City', { exact: true })).toHaveValue(city);
  }
});


for (const scenario of [
  { name: 'agrees across Gurgaon aliases', cities: ['Gurgaon', 'GURUGRAM'], expected: 'Gurugram' },
  { name: 'honors the selected city', cities: ['Gurgaon', 'Gurugram'], chosen: 'New Delhi', expected: 'Delhi' },
  { name: 'keeps the fallback for mixed cities', cities: ['Gurugram', 'Delhi'], expected: 'Mumbai' },
  { name: 'keeps the fallback for incomplete cities', cities: ['Gurugram', ''], expected: 'Mumbai' },
  { name: 'keeps the fallback for a single listing', cities: ['Gurugram'], expected: 'Mumbai' }
]) {
  test('homepage offers city ' + scenario.name, async ({ page }) => {
    await fixtures(page, ['ROLE_USER']);
    await grantTestLocation(page);
    await page.addInitScript(() => sessionStorage.setItem('nirvana.offerCity', 'Mumbai'));
    await page.route('**/api/public/discovery/catalogue-city', r => r.fulfill({ json: { city: null } }));
    await page.route('**/api/spas/search?*sort=distance*', route => {
      const content = scenario.cities.map((city, i) => ({ id: 101 + i, name: 'Nearby Spa ' + i, city, distanceKm: 0.3 + i }));
      return route.fulfill({ json: { content, page: 0, totalPages: 1, totalElements: content.length } });
    });
    await page.route('**/api/offers?*', route => {
      const city = new URL(route.request().url()).searchParams.get('city');
      return route.fulfill({ json: [{ coupon: { code: 'LOCAL', discountType: 'PERCENTAGE', percentOff: 20,
        spaName: 'Spa in ' + city, spaId: 101, validTo: '2030-12-31', someTreatmentsOnly: true },
        treatments: [{ id: 1, name: city + ' massage', currency: 'INR', minutes: 60, priceCents: 100000, offerPriceCents: 80000 }] }] });
    });
    await page.goto(scenario.chosen ? '/?city=' + encodeURIComponent(scenario.chosen) : '/');
    await expect(page.locator('#nearby article')).toHaveCount(scenario.cities.length);
    await expect(page.getByRole('heading', { name: 'Offers in ' + scenario.expected, exact: true })).toBeVisible();
    await expect(page.locator('#offers')).toContainText(scenario.expected + ' massage');
    const offersLink = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Offers', exact: true });
    await expect(offersLink).toHaveAttribute('href', '/offers?city=' + scenario.expected);
    expect(await page.evaluate(() => sessionStorage.getItem('nirvana.offerCity'))).toBe(scenario.chosen ? 'Delhi' : 'Mumbai');
  });
}
