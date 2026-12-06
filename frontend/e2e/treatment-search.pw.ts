import { test, expect } from '@playwright/test';

for (const width of [390, 1280]) {
  test('treatment search, price, next appointment and Back at ' + width, async ({page}) => {
    await page.setViewportSize({width, height: 820});
    const spas = Array.from({length: 18}, (_,i) => ({id:i+1, name:'Lotus Spa '+(i+1), city:'Gurugram', bookingMode:'INSTANT',
      startingPriceCents:30000, matchedTreatment:{id:11,name:'Deep Tissue Massage',currency:'INR',priceCents:180000,durationMinutes:60}}));
    let times = 0;
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/search-options')) return route.fulfill({json:url.searchParams.has('term')
        ? {treatments:['Deep Tissue Massage'],spas:['Deep Tissue Studio']} : {cities:[],treatments:[]}});
      if (url.pathname.endsWith('/search')) {
        const content = !url.searchParams.has('openNow') && url.searchParams.has('serviceName') ? spas : [];
        return route.fulfill({json:{content, page:0,totalPages:1,totalElements:content.length,location:'Sector 46, Gurgaon'}});
      }
      if (url.pathname.endsWith('/slots/next')) { times++; return route.fulfill({json:{start:'2030-01-01T13:00:00+05:30', timezone:'Asia/Kolkata',guests:1}}); }
      if (url.pathname.endsWith('/reviews')) return route.fulfill({json:{page:{content:[]}}});
      if (url.pathname.endsWith('/spas/18')) return route.fulfill({json:spas[17]});
      return route.fulfill({json:[]});
    });
    await page.goto('/spas');
    await page.getByLabel('Area or city',{exact:true}).fill('Sector 46, Gurgaon');
    const what = page.getByRole('combobox',{name:'Treatment or spa name'});
    await what.fill('deep tissue');
    await expect(page.getByRole('group',{name:'Spas',exact:true})).toBeVisible();
    await what.press('ArrowDown');
    await what.press('Enter');
    await expect(page.getByRole('heading',{name:/18 spas offering Deep Tissue Massage/})).toBeVisible();
    if (width < 768) await page.getByRole('button',{name:'Filters (0)'}).click();
    await page.getByRole('button',{name:'Open now',exact:true}).click();
    await expect(page.getByText(/No listed spas/)).toBeVisible();
    await page.getByRole('button',{name:'Remove Open now',exact:true}).last().click();
    const card = page.getByRole('article').last();
    await expect(card).toContainText('60 min');
    await expect(card).toContainText('1,800');
    expect(times).toBeLessThan(spas.length);
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText('Next available ·');
    expect(times).toBeGreaterThan(0);
    const link = card.getByRole('link',{name:'Lotus Spa 18',exact:true}).last();
    await link.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => window.scrollY);
    await link.click();
    await expect(page).toHaveURL(/spas\/18$/);
    await page.goBack();
    await expect(what).toHaveValue('Deep Tissue Massage');
    await expect(page.getByLabel('Area or city',{exact:true})).toHaveValue('Sector 46, Gurgaon');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y - 100);
  });
}

test('location keeps the treatment and a wider radius can recover an empty search', async ({page}) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { value: {
    getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 28.45, longitude: 77.03 } } as GeolocationPosition)
  }}));
  const searches: string[] = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/search')) {
      if (url.searchParams.has('centerLat')) {
        expect(url.searchParams.get('serviceName')).toBe('Deep Tissue Massage');
        searches.push(url.searchParams.get('radiusKm')!);
      }
      return route.fulfill({json:{content:[],page:0,totalElements:0,totalPages:0}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto('/spas?serviceName=Deep+Tissue+Massage');
  await page.getByRole('button',{name:'Use my location'}).click();
  await expect(page.getByText('No spas within 3 km match your filters.')).toBeVisible();
  await page.getByRole('button',{name:'Search within 5 km'}).click();
  await expect(page.getByText('No spas within 5 km match your filters.')).toBeVisible();
  expect(searches).toEqual(['3','5']);
  expect(page.url()).not.toContain('28.45');
});

test('availability failure can be retried and an empty booking window is shown accurately', async ({page}) => {
  let attempts = 0;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/search')) return route.fulfill({json:{content:[
      {id:1,name:'Coral Spa',bookingMode:'INSTANT',menuTreatment:{id:10,name:'Swedish Massage',currency:'INR',priceCents:125000,durationMinutes:45},
        googleRating:{stars:4.6,count:21}}],page:0,totalPages:1,totalElements:1}});
    if (path.endsWith('/services/10/slots/next')) {
      attempts++;
      return attempts === 1 ? route.fulfill({status:503,json:{}}) : route.fulfill({json:{start:null,timezone:'Asia/Kolkata',guests:1}});
    }
    return route.fulfill({json:{cities:[],treatments:[]}});
  });
  await page.goto('/spas');
  const card = page.getByRole('article').first();
  await expect(card).toContainText('21 Google reviews');
  await card.getByText('Swedish Massage', {exact:true}).scrollIntoViewIfNeeded();
  await card.getByRole('button',{name:'Times unavailable · Retry'}).click();
  await expect(card).toContainText('No slots in the booking window');
  expect(attempts).toBe(2);
});
