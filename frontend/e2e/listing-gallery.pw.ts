import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const script = readFileSync(resolve('../src/main/resources/googledata/listing-gallery.js'), 'utf8');
const photo = (index: number) => `https://lh3.googleusercontent.com/grass-cs/ListingPhotoIdentifier${index}`;

test('collects distinct gallery photos across views, stops navigation at ten and skips review images', async ({ page }) => {
  await page.route('https://*.googleusercontent.com/**', route => route.abort());
  await page.setContent(`
    <button aria-label="Photo of Test Spa"><img src="${photo(0)}=w200"></button>
    <article data-review-id="123"><img src="${photo(98)}"></article>
    <template><div role="main" aria-label="Photos of Test Spa">
      <img src="${photo(0)}=w800"><img src="${photo(1)}">
      <article data-review-id="321"><img src="${photo(99)}"></article>
      <img src="https://lh3.googleusercontent.com/geougc-cs/ReviewPhotoWithLongIdentifier">
      <img src="https://lh3.googleusercontent.com/a-/AvatarWithLongIdentifier">
    </div><button aria-label="Next photo"></button></template>`);
  await page.evaluate(() => {
    const hero = document.querySelector('button')!;
    hero.onclick = () => {
      document.body.append(document.querySelector('template')!.content.cloneNode(true));
      const next = document.querySelector<HTMLButtonElement>('[aria-label="Next photo"]')!;
      next.onclick = () => {
        const index = Number(next.dataset.clicks || 0) + 1;
        next.dataset.clicks = String(index);
        const image = document.createElement('img');
        image.src = 'https://lh3.googleusercontent.com/grass-cs/ListingPhotoIdentifier' + (index + 1);
        document.querySelector('[role="main"]')!.append(image);
      };
    };
  });
  await page.addScriptTag({ content: script });
  for (let tick = 0; tick < 12; tick++) await page.evaluate('window.nirvanaGalleryStep()');
  const actual = (await page.locator('#nirvana-listing-photos').textContent())!.split('\n');
  expect(actual).toEqual(Array.from({ length: 10 }, (_, i) => photo(i)));
  await expect(page.getByRole('button', { name: 'Next photo' })).toHaveAttribute('data-clicks', '8');
});

test('a sparse gallery exports its real count and a listing without a viewer exports nothing', async ({ page }) => {
  await page.route('https://*.googleusercontent.com/**', route => route.abort());
  await page.setContent(`<article data-review-id="123"><img src="${photo(98)}"></article>`);
  await page.addScriptTag({ content: script });
  await expect(page.locator('#nirvana-listing-photos')).toHaveCount(0);
  await page.setContent(`<div role="main" aria-label="Photos of Test Spa"><img src="${photo(1)}"><img src="${photo(2)}"></div>`);
  await page.addScriptTag({ content: script });
  expect((await page.locator('#nirvana-listing-photos').textContent())!.split('\n')).toEqual([photo(1), photo(2)]);
});

test('scrolls only the listing album and keeps every photo in a batch of twelve', async ({ page }) => {
  await page.route('https://*.googleusercontent.com/**', route => route.abort());
  await page.setContent(`<section role="main" aria-label="Photos of Test Spa" style="height:100px;overflow-y:auto">
      <img src="${photo(0)}"><div style="height:900px"></div></section>
      <article data-review-id="123" style="height:100px;overflow-y:auto"><div style="height:900px"></div></article>`);
  await page.evaluate(() => {
    const album = document.querySelector<HTMLElement>('[role="main"]')!;
    album.addEventListener('scroll', () => {
      for (let i = 1; i < 12; i++) {
        const image = document.createElement('img');
        image.src = 'https://lh3.googleusercontent.com/grass-cs/ListingPhotoIdentifier' + i;
        album.append(image);
      }
    }, { once: true });
  });
  await page.addScriptTag({ content: script });
  await expect(page.locator('[role="main"] img')).toHaveCount(12);
  await page.evaluate('window.nirvanaGalleryStep()');
  expect((await page.locator('#nirvana-listing-photos').textContent())!.split('\n')).toHaveLength(12);
  expect(await page.locator('article').evaluate(el => el.scrollTop)).toBe(0);
});
