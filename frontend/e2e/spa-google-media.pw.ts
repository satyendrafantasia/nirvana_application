import { expect, test } from '@playwright/test';

test.describe('touch carousel', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a tap on Next requests the gallery for a cover-only spa', async ({ page }) => {
    let requests = 0;
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/spas/7')) return route.fulfill({ json: {
        id: 7, name: 'Orchid Spa', googleListingLinked: true, heroImageUrl: '/hero-spa-480.webp'
      } });
      if (path.endsWith('/google-photos')) {
        requests++;
        return route.fulfill({ json: { photos: [] } });
      }
      if (path.endsWith('/reviews')) return route.fulfill({ json: { page: { content: [] } } });
      return route.fulfill({ json: [] });
    });
    await page.goto('/spas/7');
    const next = page.getByRole('button', { name: 'Next photo' });
    await expect(next).toBeVisible();
    expect(requests).toBe(0);
    await next.tap();
    await expect(next).toHaveCount(0);
    expect(requests).toBe(1);
  });
});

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
  await expect(page.getByRole('button', { name: 'Next photo' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Load Google reviews' })).toHaveCount(0);
  expect(calls.filter(path => /\/google-(photos|reviews)/.test(path))).toEqual([]);
});

for (const storefront of [false, true]) {
  test('Google photos and reviews load on request on the ' + (storefront ? 'storefront' : 'listing'), async ({ page }) => {
    const name = 'Orchid Spa';
    const photos: string[] = [];
    let details = 0;
    let reviews = 0;
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/storefront')) return route.fulfill({ json: { spaId: 7, name } });
      if (url.pathname.endsWith('/spas/7')) return route.fulfill({
        json: { id: 7, name, googlePlaceId: 'linked', googleListingLinked: true, heroImageUrl: storefront ? undefined : '/hero-spa-480.webp' }
      });
      if (url.pathname.endsWith('/reviews')) return route.fulfill({ json: { page: { content: [] } } });
      if (url.pathname.endsWith('/google-photos')) {
        details++;
        expect(url.searchParams.has('includeReviews')).toBe(false);
        if (storefront && details === 1) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({ json: {
          id: 'linked',
          photos: ['one', 'two'].map(id => ({ name: 'places/linked/photos/' + id, authorAttributions: [{ displayName: id }] }))
        } });
      }
      if (url.pathname.endsWith('/google-reviews')) {
        reviews++;
        return route.fulfill({ json: { id: 'linked', reviews: [{ name: 'review1', authorAttribution: { displayName: 'Mira' }, originalText: { text: 'A lovely visit.' } }]
        } });
      }
      if (url.pathname.endsWith('/image')) {
        photos.push(url.pathname.split('/').at(-2)!);
        return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Z9sAAAAASUVORK5CYII=', 'base64') });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto(storefront ? '/s/7/orchid-spa' : '/spas/7');
    const gallery = page.getByRole('region', { name: 'Photos of ' + name });
    const next = gallery.getByRole('button', { name: 'Next photo' });
    const previous = gallery.getByRole('button', { name: 'Previous photo' });
    const loadReviews = page.locator('#reviews').getByRole('button', { name: 'Load Google reviews' });
    await expect(next).toBeVisible();
    await expect(previous).toHaveCount(0);
    await expect(loadReviews).toHaveCount(1);
    expect([details, reviews, photos.length]).toEqual([0, 0, 0]);
    if (storefront) {
      await loadReviews.click();
      await expect(page.locator('#reviews').getByText('A lovely visit.')).toBeVisible();
      expect([details, photos.length]).toEqual([0, 0]);
    }
    await next.click();
    if (storefront) {
      await expect(gallery.getByRole('alert')).toBeVisible();
      await gallery.getByRole('button', { name: 'Retry photos' }).click();
    }
    const slides = gallery.locator('[aria-roledescription="slide"]');
    const track = gallery.getByTestId('photo-track');
    const expectSlide = (index: number) =>
      expect.poll(() => track.evaluate(el => el.scrollLeft / el.clientWidth)).toBeCloseTo(index, 1);
    const first = slides.nth(1);
    const second = slides.nth(2);
    await expectSlide(1);
    await expect(first.locator('figcaption')).toContainText('one');
    await expect.poll(() => photos.includes('one')).toBe(true);
    expect(photos).toEqual(['one']);
    expect(reviews).toBe(storefront ? 1 : 0);
    await next.click();
    await expectSlide(2);
    await expect(second.locator('figcaption')).toContainText('two');
    await expect(next).toHaveCount(0);
    await previous.click();
    await expectSlide(1);
    await previous.click();
    await expectSlide(0);
    await expect(previous).toHaveCount(0);
    await next.click();
    await expectSlide(1);
    if (!storefront) await loadReviews.click();
    await expect(page.locator('#reviews').getByText('Mira', { exact: true })).toBeVisible();
    expect(details).toBe(storefront ? 2 : 1);
    expect(reviews).toBe(1);
    expect(photos).toEqual(['one', 'two']);
  });
}
