import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { OfferGroups } from './OffersPage';
import { groupOffers, type CityOffer } from './cityOffers';

const render = (node: React.ReactNode) => renderToStaticMarkup(<StaticRouter location="/offers">{node}</StaticRouter>);

const offer = (spaId: number, offerPrice: number | null = 160000): CityOffer => ({
  coupon: { code: 'RITUAL' + spaId, spaId, spaName: 'Spa ' + spaId, discountType: 'PERCENTAGE', percentOff: 20,
    validTo: '2027-01-04', someTreatmentsOnly: true, maxDiscountCents: 50000 },
  locality: 'Sector ' + spaId, usesPerGuest: 1,
  treatments: [{ id: spaId * 10, name: 'Deep Tissue Massage', minutes: 60, priceCents: 200000, offerPriceCents: offerPrice, currency: 'INR' }]
});

describe('offers page', () => {
  it('leads each offer with its discount and treatment, then lists every spa with price, saving, code and booking link', () => {
    const html = render(<OfferGroups city="Gurugram" groups={groupOffers([offer(1), offer(2)])} />);
    expect(html).toContain('<span class="offers-badge">20% off</span> Deep Tissue Massage</h2>');
    expect(html).toContain('<li>2 spas in Gurugram</li><li>Up to ₹500</li>');
    expect(html).toMatch(/<h3><a href="\/spas\/1"[^>]*>Spa 1<\/a><\/h3>/);
    expect(html).toContain('Sector 1 · Gurugram');
    expect(html).toContain('<b>₹1,600</b> <del><span class="sr-only">was </span>₹2,000</del>');
    expect(html).toContain('Save ₹400');
    expect(html).toContain('<code>RITUAL2</code>');
    expect(html).toContain('aria-label="Copy code RITUAL2"');
    expect(html).toContain('Ends 4 Jan 2027 · 1 use per guest');
    expect(html).toContain('href="/booking/offer/2/20?code=RITUAL2"');
    expect(html).toContain('<span class="sr-only">: Deep Tissue Massage at Spa 2</span>');
  });

  it('shows the list price without a saving when the discount depends on the booking total', () => {
    const html = render(<OfferGroups city="Gurugram" groups={groupOffers([offer(3, null)])} />);
    expect(html).toContain('<b>₹2,000</b>');
    expect(html).toContain('discount depends on booking value');
    expect(html).not.toContain('Save ₹');
    expect(html).not.toContain('<del>');
  });
});
