import { expect, test } from '@playwright/test';

test('owner opens Therapists directly and manages an optional portrait and Nature', async ({ page }) => {
  const owner = { userId: 7, username: 'owner@example.test', roles: ['ROLE_SPA_OWNER'] };
  const spa = { id: 81, name: 'Raas Wellness', active: true, kycStatus: 'APPROVED' };
  let profile: Record<string, unknown> | undefined;
  let uploaded = false;
  await page.addInitScript(() => localStorage.setItem('nirvana_session_present','fixture'));
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const base = '/api/owner/spas/81/';
    if (path === '/api/auth/browser-session') return route.fulfill({ json: { ...owner, accessToken: 'fixture' } });
    if (path === '/api/auth/me') return route.fulfill({ json: owner });
    if (path === '/api/onboarding/spas') return route.fulfill({ json: [spa] });
    if (path === base+'services') return route.fulfill({ json: [{id: 2, name:'Massage', active:true}] });
    if (path === base+'therapist-visibility') return route.fulfill({ json: {names: true, labels: true} });
    if (path === '/api/media/presign') {
      expect(req.postDataJSON()).toMatchObject({spaId:81,mediaType:'IMAGE',contentType:'image/png'});
      return route.fulfill({json:{ uploadUrl: '/api/test-upload', objectKey: 'incoming-key' }});
    }
    if (path === '/api/test-upload') {
      expect(req.method()).toBe('PUT'); uploaded = true;
      return route.fulfill({status:200,body:''});
    }
    if (path === base+'therapists' && req.method() === 'GET') return route.fulfill({json: profile ? [profile] : []});
    if (path === base+'therapists' && req.method() === 'POST') {
      expect(uploaded).toBe(true);
      expect(req.postDataJSON()).toMatchObject({name:'Maya',nature:'Professional',photoUploadKey:'incoming-key',serviceIds:[2]});
      profile = {...req.postDataJSON(), id:44,version:0,profileImageUrl:'/favicon.ico'};
      return route.fulfill({json:profile});
    }
    if (path === base+'therapists/44' && req.method() === 'PUT') {
      expect(req.postDataJSON()).toMatchObject({nature:'Cooperative',removePhoto:true,version:0});
      profile = {...req.postDataJSON(),id:44,version:1,profileImageUrl:null};
      return route.fulfill({json:profile});
    }
    if (path === base+'therapists/44' && req.method() === 'DELETE') {
      profile = {...profile,active:false,available:false};
      return route.fulfill({status:200,body:''});
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/owner/services?spa=81');
  await page.getByRole('navigation',{name:'Owner workspace'}).getByRole('link',{name:'Therapists',exact:true}).click();
  await expect(page).toHaveURL(/owner\/therapists\?spa=81/);
  await expect(page.getByText('Booking policy',{exact:true})).toHaveCount(0);
  await page.getByRole('textbox',{name:/^Name \*/}).fill('Maya');
  await page.getByLabel('Nature').selectOption('Professional');
  await page.getByLabel('Massage',{exact:true}).check();
  await page.getByLabel('Profile photo (optional)').setInputFiles({name:'portrait.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC9sAAAAASUVORK5CYII=','base64')});
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.locator('article').filter({hasText:'Maya'})).toContainText('Professional');
  await page.getByRole('button',{name:'Edit Maya'}).click();
  await page.getByRole('button',{name:'Remove photo'}).click();
  await page.getByLabel('Nature').selectOption('Cooperative');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.locator('article').filter({hasText:'Maya'})).toContainText('Cooperative');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Remove therapist'}).click();
  await expect(page.locator('article').filter({hasText:'Maya'})).toContainText('Inactive');
});
