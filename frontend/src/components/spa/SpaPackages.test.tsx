import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpaPackages, priceParts, validityText } from './SpaPackages';
import { SpaPackages as FromProfile } from './SpaProfile';
import { AuthContext } from '../../contexts/AuthContext';

const auth = (signedIn: boolean) =>
  ({
    user: signedIn ? { id: '1', email: 'guest@example.test' } : null,
    token: null,
    isLoading: false
  }) as unknown as React.ContextType<typeof AuthContext>;

const silver = {
  id: 2,
  packageType: 'SILVER',
  description: '',
  amountCents: 500000,
  currency: 'INR',
  sessions: 5,
  validityDays: 90,
  eligibleSpaCount: 2
};

const render = (
  spaPackages: unknown[],
  { signedIn = true, services, phone }: { signedIn?: boolean; services?: unknown[]; phone?: string } = {}
) => {
  const qc = new QueryClient();
  qc.setQueryData(['spa', '7'], { id: '7', name: 'Lotus Day Spa', defaultCurrency: 'INR', phone });
  qc.setQueryData(['spa-packages', '7'], spaPackages);
  if (services) qc.setQueryData(['spa-services', '7'], services);
  // The server returns only the Nirvana packages usable at spa 7.
  qc.setQueryData(['packages', 'spa', '7'], [silver]);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={auth(signedIn)}>
        <StaticRouter location="/spas/7">
          <SpaPackages spaId="7" />
        </StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
};

/** The text of each plan card, in page order. */
const cards = (html: string) =>
  [...html.matchAll(/<article aria-label="([^"]*)"[\s\S]*?<\/article>/g)].map((m) => ({
    name: m[1],
    html: m[0],
    text: m[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  }));

const comfort = {
  id: 1,
  level: 'GOLD',
  price: 25999,
  freeSessionsCount: 10,
  validityDays: 90,
  title: 'Comfort',
  tagline: 'Start a regular routine',
  tierLabel: 'Popular',
  inclusions: ['Aroma / Swedish / Deep tissue', 'Free herbal tea'],
  serviceIds: [11, 12]
};
const corporate = {
  id: 3,
  level: 'PLATINUM',
  price: 149999,
  freeSessionsCount: 65,
  validityDays: 730,
  title: 'Corporate Plus',
  tierLabel: 'Best value',
  highlighted: true,
  inclusions: ['Every massage on the menu']
};
const menu = [
  { id: '11', name: 'Swedish Massage', price: 3999, durationMinutes: 60, currency: 'INR' },
  { id: '12', name: 'Deep Tissue', price: 4999, durationMinutes: 60, currency: 'INR' },
  { id: '13', name: 'Hammam', price: 2499, durationMinutes: 45, currency: 'INR' }
];

describe('spa packages section', () => {
  it('is what the spa page shows for packages', () => {
    expect(FromProfile).toBe(SpaPackages);
  });

  it("shows each plan's own price, validity, sessions, label, tagline and inclusions, cheapest first", () => {
    const html = render([corporate, comfort], { services: menu });
    const [first, second] = cards(html);
    expect(first.name).toBe('Comfort');
    expect(second.name).toBe('Corporate Plus');
    // A small ₹ beside a big Indian-grouped number.
    expect(first.html).toContain('aria-label="₹25,999"');
    expect(second.html).toContain('aria-label="₹1,49,999"');
    expect(first.text).toContain('Popular');
    expect(first.text).toContain('3 months · 10 sessions');
    expect(first.text).toContain('Start a regular routine');
    expect(first.text).toContain('10 sessions');
    expect(first.text).toContain('Aroma / Swedish / Deep tissue');
    expect(first.text).toContain('Free herbal tea');
    // The included services by name, then validity and where it can be used.
    expect(first.text).toContain('Swedish Massage / Deep Tissue');
    expect(first.text).toContain('Valid for 3 months');
    expect(first.text).toContain('Use at this spa only');
    expect(first.text).toContain('Inclusive of all taxes');
    expect(first.text).toContain('Buy for ₹25,999');
    expect(second.text).toContain('2 years · 65 sessions');
    expect(second.text).toContain('Any treatment on the menu');
  });

  it('works out the price per session and the saving against single visits from real prices', () => {
    const [comfortCard, corporateCard] = cards(render([comfort, corporate], { services: menu }));
    // 25,999 / 10 = 2,600 a session; the priciest included treatment is 4,999: 47% less.
    expect(comfortCard.text).toContain('about ₹2,600 a session · save up to 47%');
    // 1,49,999 / 65 = 2,308 against the priciest on the whole menu, 4,999: 53% less.
    expect(corporateCard.text).toContain('about ₹2,308 a session · save up to 53%');
    // Without prices there is no saving claim.
    expect(render([comfort])).not.toContain('save up to');
  });

  it('fills in the highlighted plan and leaves the others outlined', () => {
    const [plain, featured] = cards(render([comfort, corporate]));
    expect(featured.html).toContain('data-highlighted="true"');
    expect(featured.html).toContain('bg-primary-700 text-white');
    expect(plain.html).not.toContain('data-highlighted');
  });

  it('falls back to the level for the name and pill when the owner set neither', () => {
    const [card] = cards(render([{ id: 1, level: 'GOLD', price: 3999, freeSessionsCount: 6 }]));
    expect(card.name).toBe('Gold plan');
    expect(card.text).toContain('Gold');
    expect(card.text).toContain('No expiry');
    expect(card.text).toContain('Any treatment on the menu');
  });

  it('is two columns at phone width and three on wide screens, with the terms card in the grid', () => {
    const html = render([comfort, corporate]);
    expect(html).toMatch(/id="package-plans" class="[^"]*grid-cols-2[^"]*lg:grid-cols-3/);
    expect(html).toContain('Good to know');
    expect(html).toContain('href="#package-faq"');
    expect(html).toContain('Know more');
  });

  it('explains benefits, the four steps and common questions, using the spa’s validity', () => {
    const html = render([comfort, corporate], { services: menu });
    expect(html).toContain('Why buy a plan?');
    expect(html).toContain('Save up to 53%');
    expect(html).toContain('How does it work?');
    for (const step of ['Choose a plan', 'Pay once', 'Book your visits', 'Relax and repeat']) expect(html).toContain(step);
    // Each step shows its own photo: a phone, a payment, the front desk and a guest relaxing.
    for (const id of [5938216, 4199524, 7755676, 3921392]) expect(html).toContain('photos/' + id + '/');
    // And each benefit shows a photo for its icon: savings, a calendar, treatment oils and a phone.
    for (const id of [5872182, 16247538, 3865676, 17514177]) expect(html).toContain('photos/' + id + '/');
    expect(html).toContain('id="package-faq"');
    expect(html).toContain('<summary');
    expect(html).toContain('Comfort: 3 months');
    expect(html).toContain('Corporate Plus: 2 years');
  });

  it('asks signed-out guests to sign in to buy, and offers the featured plan in the mobile bar', () => {
    const out = render([comfort, corporate], { signedIn: false, phone: '+91 80 5550 1234' });
    expect(out).toContain('Sign in to buy');
    expect(out).not.toContain('Buy for');
    expect(out).toContain('Sign in to buy a plan');
    expect(out).toContain('href="tel:+91 80 5550 1234"');
    expect(render([comfort, corporate])).toContain('Buy Corporate Plus');
  });

  it("keeps the spa's own packages and Nirvana's in separate, labelled tabs", () => {
    const html = render([comfort]);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('This spa&#x27;s packages (1)');
    expect(html).toContain('Nirvana packages (1)');
    expect(html).toMatch(/aria-selected="true"[^>]*>This spa&#x27;s packages/);
    expect(html).toContain('Packages from Lotus Day Spa');
    expect(html).not.toContain('Silver package');
  });

  it('opens on Nirvana packages when the spa sells none of its own', () => {
    const html = render([]);
    expect(html).toMatch(/aria-selected="true"[^>]*>Nirvana packages/);
    expect(html).toContain('Sold by Nirvana.');
    const [card] = cards(html);
    expect(card.name).toBe('Silver package');
    expect(card.html).toContain('aria-label="₹5,000"');
    expect(card.text).toContain('Use here or at 1 other Nirvana spas');
    expect(card.text).toContain('Valid for 3 months');
  });

  it('formats prices and validity', () => {
    expect(priceParts(14999900, 'INR')).toEqual({ symbol: '₹', number: '1,49,999' });
    expect(priceParts(199950, 'INR')).toEqual({ symbol: '₹', number: '1,999.50' });
    expect(validityText(30)).toBe('1 month');
    expect(validityText(180)).toBe('6 months');
    expect(validityText(365)).toBe('1 year');
    expect(validityText(14)).toBe('2 weeks');
    expect(validityText(45)).toBe('45 days');
    expect(validityText(null)).toBeUndefined();
  });
});
