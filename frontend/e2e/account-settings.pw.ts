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


test('a customer can verify a new mobile number from Profile', async ({ page }) => {
  let phone: string | undefined;
  await page.route('**/api/me/account', route => route.fulfill({ json: {
    id: 7, firstName: 'Mira', email: 'mira@example.test', emailVerified: true, phone,
    phoneVerified: !!phone, marketingOptIn: false, timezone: 'Asia/Kolkata'
  } }));
  await page.route('**/api/auth/phone-codes', route => route.fulfill({ json: { mode: 'SMS' } }));
  await page.route('**/api/me/account/contacts', async route => {
    expect(route.request().postDataJSON()).toEqual({ channel: 'PHONE', phone: '+919000100201' });
    await route.fulfill({ json: { requestId: 'phone-change' } });
  });
  await page.route('**/api/me/account/contacts/phone-change/verify', async route => {
    expect(route.request().postDataJSON()).toEqual({ code: '382945' });
    phone = '+919000100201';
    await route.fulfill({ status: 204 });
  });
  await page.goto('/me/settings');
  await page.getByRole('button', { name: 'Add a phone number' }).click();
  await page.getByLabel('New mobile number').fill('9000100201');
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await expect(page.getByText('No phone number added')).toBeVisible();
  await page.getByRole('textbox', { name: /^Verification code/ }).fill('382945');
  await page.getByRole('button', { name: 'Verify and save number' }).click();
  await expect(page.getByText('Mobile number verified and saved.')).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: '+919000100201' })).toBeVisible();
});

test('new contact email link verifies a change on the current session', async ({ page }) => {
  const id = 'ab8df2c9-0db3-4542-9ca4-85859e289bf8';
  let verified = false;
  await page.route('**/api/me/account/contacts/' + id + '/verify', async route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'new@example.test', code: 'example-code' });
    verified = true;
    await route.fulfill({ status: 204 });
  });
  await page.goto('/auth/email-link?flow=contact-email&mode=signIn&request=' + id + '&oobCode=example-code');
  await page.getByLabel('Email that received this link').fill('new@example.test');
  await page.getByRole('button', { name: 'Save verified email' }).click();
  await expect(page).toHaveURL(/me.settings$/);
  expect(verified).toBe(true);
});

test('using the linked Google email saves it as the contact on the same profile', async ({ page }) => {
  let saved = false;
  await page.route('**/api/me/account', route => route.fulfill({ json: {
    id: 7, firstName: 'Mira', email: saved ? 'linked@example.test' : null,
    emailVerified: saved, timezone: 'Asia/Kolkata', marketingOptIn: false
  } }));
  await page.route('**/api/me/account/google', route => route.fulfill({ json: {
    customer: true, email: 'linked@example.test', recentEmailLink: false
  } }));
  await page.route('**/api/me/account/contacts/google', async route => {
    expect(route.request().method()).toBe('POST');
    saved = true;
    await route.fulfill({ status: 204 });
  });
  await page.goto('/me/settings');
  await page.getByRole('button', { name: 'Use my Google email' }).click();
  await expect(page.getByText('Email verified and saved.')).toBeVisible();
  await expect(page.locator('.account-contacts dt').first()).toHaveText('Email');
  await expect(page.locator('.account-contacts dd').first()).toHaveText('linked@example.test');
});
