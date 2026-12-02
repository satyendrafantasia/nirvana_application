import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test('public therapist directory at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/spas/164')) return route.fulfill({ json: {
        id: 164, name: 'Test Spa', therapistTypesAvailable: ['NORTH_EAST', 'THAI'],
        publicTherapists: [
          { category: 'Thai', name: 'Maya', bio: 'Specialises in deep tissue massage.', experienceYears: 6 },
          { category: 'Thai' }, { category: 'African' }, { name: 'Coco' }
        ]
      } });
      if (path.endsWith('/reviews')) return route.fulfill({ json: { page: { content: [] } } });
      return route.fulfill({ json: [] });
    });
    await page.goto('/spas/164');
    const nav = page.getByRole('navigation', { name: 'On this page' });
    await expect(nav.getByRole('link')).toHaveText(['About', 'Services', 'Therapist', 'Packages', 'Reviews', 'Location']);
    await nav.getByRole('link', { name: 'Therapist' }).click();
    await expect(page.getByRole('heading', { name: 'Meet your therapists' })).toBeInViewport();
    const team = page.locator('#therapists');
    const thai = team.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Thai', exact: true }) });
    await expect(thai).toContainText('Maya');
    await expect(thai).toContainText('6 years of experience');
    await expect(thai).toContainText('1 more therapist');
    await expect(team.getByRole('heading', { name: 'Northeast' })).toBeVisible();
    await expect(team.getByRole('heading', { name: 'African' })).toBeVisible();
    await expect(team.getByRole('article').filter({ hasText: 'Spa team' })).toContainText('Coco');
  });
}
