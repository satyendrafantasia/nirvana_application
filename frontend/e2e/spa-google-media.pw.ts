import { expect, test } from '@playwright/test';

test('an address-only Google Place ID does not offer business photos or reviews', async ({ page }) => {
  const calls: string[] = [];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (path.endsWith('/spas/9')) return route.fulfill({
      json: { id: 9, name: 'Garden Spa', googlePlaceId: 'street-address', googleListingLinked: false }
    });
    if (path.endsWith('/reviews')) return route.fulfill({ json: { page: { content: [] } } });
    return route.fulfill({ json: [] });
  });
  await page.goto('/spas/9');
  await expect(page.getByRole('heading', { name: 'Garden Spa', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /photos and reviews from Google/ })).toHaveCount(0);
  expect(calls.filter(path => path.includes('/google-photos'))).toEqual([]);
});

for (const storefront of [false, true]) {
  test('Google photos and reviews load on request on the ' + (storefront ? 'storefront' : 'listing'), async ({ page }) => {
    const name = 'Orchid Spa';
    const photos: string[] = [];
    let details = 0;
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/storefront')) return route.fulfill({ json: { spaId: 7, name } });
      if (url.pathname.endsWith('/spas/7')) return route.fulfill({
        json: { id: 7, name, googlePlaceId: 'linked', googleListingLinked: true, heroImageUrl: storefront ? undefined : '/hero-spa-480.webp' }
      });
      if (url.pathname.endsWith('/reviews')) return route.fulfill({ json: { page: { content: [] } } });
      if (url.pathname.endsWith('/google-photos')) {
        details++;
        expect(url.searchParams.get('includeReviews')).toBe('true');
        if (storefront && details === 1) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({ json: {
          id: 'linked',
          photos: ['one', 'two'].map(id => ({ name: 'places/linked/photos/' + id, authorAttributions: [{ displayName: id }] })),
          reviews: [{ name: 'review1', authorAttribution: { displayName: 'Mira' }, originalText: { text: 'A lovely visit.' } }]
        } });
      }
      if (url.pathname.endsWith('/image')) {
        photos.push(url.pathname.split('/').at(-2)!);
        return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Z9sAAAAASUVORK5CYII=', 'base64') });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto(storefront ? '/s/7/orchid-spa' : '/spas/7');
    const show = page.getByRole('button', { name: 'View more photos and reviews from Google' });
    await expect(show).toBeVisible();
    expect(details).toBe(0);
    expect(photos).toEqual([]);
    await show.click();
    if (storefront) await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(page.getByText('A lovely visit.')).toBeVisible();
    await expect(page.getByText('Mira', { exact: true })).toBeVisible();
    await expect(page.locator('figcaption')).toHaveText('one');
    expect(photos).toEqual(['one']);
    await page.getByRole('button', { name: 'Next photo' }).click();
    await expect(page.locator('figcaption')).toHaveText('two');
    await page.getByRole('button', { name: 'Hide Google photos and reviews' }).click();
    await show.click();
    await expect(page.getByText('A lovely visit.')).toBeVisible();
    expect(details).toBe(storefront ? 2 : 1);
    expect(photos).toEqual(['one', 'two']);
  });
}
