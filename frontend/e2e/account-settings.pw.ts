import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('nirvana_session_present', 'fixture'));
  const user = { userId: 7, username: 'test@example.test', roles: ['ROLE_CUSTOMER'] };
  const account = { id: 7, firstName: 'Mira', lastName: 'Roy', homeCity: 'Delhi',
    email: user.username, emailVerified: true, phoneVerified: false, timezone: 'Asia/Kolkata',
    marketingOptIn: false, loyaltyPoints: 25 };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    switch (path) {
      case '/api/auth/browser-session': return route.fulfill({ json: { ...user, accessToken: 'fixture' } });
      case '/api/auth/me': return route.fulfill({ json: user });
      case '/api/me/account':
        if (route.request().method() === 'PUT') Object.assign(account, route.request().postDataJSON());
        return route.fulfill({ json: account });
      case '/api/me/loyalty': return route.fulfill({ json: { balance: 25, history: [], pointValuePaise: 100,
        maxRedeemPercent: 20, pointsPer100Rupees: 1, expiryMonths: 12 } });
      case '/api/me/referral': return route.fulfill({ json: { code: 'TESTCODE', invited: 0, rewarded: 0, monthlyCap: 5 } });
      case '/api/me/account/deletion': return route.fulfill({ json: { graceDays: 7, blockers: [] } });
      default: return route.fulfill({ json: {} });
    }
  });
});

test('desktop starts on Profile and keeps the draft across sections and browser Back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto('/me/settings');
  const nav = page.getByRole('navigation', { name: 'Account sections' });
  const profile = page.getByRole('heading', { name: 'Profile', exact: true });
  await expect(profile).toBeVisible();
  expect((await nav.boundingBox())!.x).toBeLessThan((await profile.boundingBox())!.x);
  await page.getByLabel('First name').fill('Mira Rose');
  await nav.getByRole('link', { name: 'Loyalty points' }).click();
  await expect(profile).toBeHidden();
  await expect(page.getByText('No points activity yet.')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('First name')).toHaveValue('Mira Rose');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Your profile is saved.')).toBeVisible();
  await nav.getByRole('link', { name: 'Sign-in & security' }).click();
  await page.reload();
  await expect(page.getByLabel('Current password', { exact: false }).first()).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Sign-in & security' })).toHaveAttribute('aria-current', 'page');
});

test('mobile section picker reaches referrals, benefits and privacy without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/me/settings');
  const picker = page.getByRole('combobox', { name: 'Account section' });
  await expect(picker).toHaveValue('profile');
  await picker.selectOption('referrals');
  await expect(page.getByRole('button', { name: 'Copy invite link' })).toBeVisible();
  await picker.selectOption('benefits');
  await expect(page.getByRole('link', { name: 'View corporate benefits' })).toBeVisible();
  await picker.selectOption('privacy');
  await expect(page.getByRole('button', { name: 'Download my data' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete my account' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/me/settings?section=unknown');
  await expect(picker).toHaveValue('profile');
});

test('profile displays the linked Google email when the contact email is missing', async ({ page }) => {
  await page.route('**/api/me/account', route => route.fulfill({ json: {
    id: 7, firstName: 'Mira', email: null, phone: null, emailVerified: false, phoneVerified: false,
    timezone: 'Asia/Kolkata', marketingOptIn: false
  } }));
  await page.route('**/api/me/account/google', route => route.fulfill({ json: {
    customer: true, email: 'linked@example.test', recentEmailLink: false
  } }));
  await page.goto('/me/settings');
  const contacts = page.locator('.account-contacts');
  await expect(contacts.getByText('Google sign-in email')).toBeVisible();
  await expect(contacts.getByText('linked@example.test')).toBeVisible();
  await expect(contacts.getByText('No phone number added')).toBeVisible();
});

test('profile prefers the account contact email and shows its saved phone number', async ({ page }) => {
  await page.route('**/api/me/account', route => route.fulfill({ json: {
    id: 7, firstName: 'Mira', email: 'contact@example.test', phone: '+12025550123',
    emailVerified: true, phoneVerified: true, timezone: 'Asia/Kolkata', marketingOptIn: false
  } }));
  await page.route('**/api/me/account/google', route => route.fulfill({ json: {
    customer: true, email: 'linked@example.test', recentEmailLink: false
  } }));
  await page.goto('/me/settings');
  const contacts = page.locator('.account-contacts');
  await expect(contacts.getByText('contact@example.test')).toBeVisible();
  await expect(contacts.getByText('+12025550123')).toBeVisible();
  await expect(contacts.getByText('linked@example.test')).toHaveCount(0);
});
