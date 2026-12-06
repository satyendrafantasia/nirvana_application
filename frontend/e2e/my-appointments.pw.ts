import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test('appointment summaries and per-booking actions at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(() => localStorage.setItem('nirvana_session_present', 'fixture'));
    const user = { userId: 4, username: 'guest@example.test', roles: ['ROLE_CUSTOMER'] };
    const visit = { bookingId: 81, bookingReference: 'BOOK-A', spaId: 5, spaName: 'Serenity Luxury Spa',
      serviceId: 25, serviceName: 'Deep Tissue Massage', serviceDurationMinutes: 60, servicePriceCents: 230000,
      currency: 'INR', payAtSpaCheckoutCents: 200000, startTs: '2030-07-03T13:30:00Z',
      status: 'CONFIRMED', paymentMode: 'OFFLINE', therapistName: 'Maya' };
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      switch (url.pathname) {
        case '/api/auth/browser-session': return route.fulfill({ json: { ...user, accessToken: 'fixture' } });
        case '/api/auth/me': return route.fulfill({ json: user });
        case '/api/me/bookings': return route.fulfill({ json: { page: { totalPages: 2,
          content: url.searchParams.get('page') === '1' ? [{ ...visit, bookingReference: 'OLDER', bookingId: 80 }] :
            [visit, { ...visit, bookingId: 82, bookingReference: 'BOOK-B', serviceName: 'Aromatherapy Massage' }] } } });
        case '/api/me/reviews': return route.fulfill({ json: { page: { content: [] } } });
        case '/api/bookings/81/invoice/pdf': return route.fulfill({ contentType: 'application/pdf', body: '%PDF-test' });
        default: return route.fulfill({ json: url.pathname.endsWith('/therapists') ? { named: [], labels: [] } : [] });
      }
    });
    await page.goto('/me/bookings');
    const card = page.getByRole('article', { name: 'Deep Tissue Massage' });
    await expect(card.getByText('₹2,000.00')).toBeVisible();
    await expect(card.getByText('Confirmed', { exact: true })).toBeVisible();
    const details = card.locator('summary').first();
    const invoice = card.getByRole('button', { name: 'Download pro forma invoice PDF' });
    await expect(invoice).toBeHidden();
    await details.focus();
    await page.keyboard.press('Enter');
    await expect(card.getByText('Therapist: Maya')).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), invoice.click()]);
    expect(download.suggestedFilename()).toBe('invoice-BOOK-A.pdf');
    await card.getByRole('button', { name: 'Reschedule' }).click();
    await expect(card.getByLabel('New appointment date')).toBeVisible();
    await expect(page.getByRole('article', { name: 'Aromatherapy Massage' }).getByRole('button', { name: 'Health form' })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('OLDER', { exact: false }).last()).toBeVisible();
    await expect(page.getByText('Page 2 of 2')).toBeVisible();
  });
}
