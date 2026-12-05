import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { OffersBand, offerCard, HOME_OFFER_LIMIT } from './HomeOffers';
import { groupOffers, type CityOffer } from '../Info/cityOffers';

const render = (node: React.ReactNode) => renderToStaticMarkup(<StaticRouter location="/">{node}</StaticRouter>);

const offer = (spaId: number, treatment: string, validTo = '2030-12-31', price = 200000, offerPrice: number | null = 160000): CityOffer => ({
  coupon: { code: 'SPA' + spaId, spaId, spaName: 'Spa ' + spaId, discountType: 'PERCENTAGE', percentOff: 20,
    validTo, someTreatmentsOnly: true, maxDiscountCents: 50000 },
  treatments: [{ id: spaId * 10, name: treatment, minutes: 60, priceCents: price, offerPriceCents: offerPrice, currency: 'INR' }]
});

describe('home page offers band', () => {
  it('sums up each offer: the spas, the last day and the lowest offer price', () => {
    const [group] = groupOffers([offer(1, 'Deep Tissue', '2030-12-31', 250000, 200000), offer(2, 'Deep Tissue', '2031-01-15', 200000, 160000)]);
    expect(offerCard(group)).toEqual({
      spas: 'Spa 1 + 1 more', until: 'Until 15 Jan', cta: 'See 2 spas',
      from: { now: '₹1,600', was: '₹2,000' }
    });
    const [single] = groupOffers([offer(3, 'Facial', '2030-06-30', 100000, null)]);
    expect(offerCard(single)).toMatchObject({ spas: 'Spa 3', cta: 'See 1 spa', from: null });
  });

  it('shows up to three linked offer cards with the discount, treatment and terms', () => {
    const groups = groupOffers(['Deep Tissue', 'Swedish', 'Thai', 'Hot Stone'].map((t, i) => offer(i + 1, t)));
    const html = render(<OffersBand city="Gurugram" state="ready" groups={groups} />);
    expect(html.match(/class="city-offer-tile"/g)).toHaveLength(HOME_OFFER_LIMIT);
    expect(html).toContain('Offers in Gurugram');
    expect(html).toContain('20% off');
    expect(html).toContain('<h3>Deep Tissue</h3>');
    expect(html).toContain('Up to ₹500');
    expect(html).toContain('href="/offers?city=Gurugram&amp;offer=');
    expect(html).toContain('href="/offers?city=Gurugram"');
    expect(html).toContain('<span class="sr-only">was </span>₹2,000');
    expect(html).toContain('alt=""');
  });

  it('announces loading with placeholder cards that screen readers skip', () => {
    const html = render(<OffersBand city="Pune" state="loading" />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Loading offers in Pune');
    expect(html.match(/class="city-offer-skeleton" aria-hidden="true"/g)).toHaveLength(HOME_OFFER_LIMIT);
    expect(html).not.toContain('city-offer-tile');
  });

  it('says when a city has no offers and points to its spas instead', () => {
    const html = render(<OffersBand city="Pune" state="empty" />);
    expect(html).toContain('No offers in Pune just now');
    expect(html).toContain('href="/spas?city=Pune"');
    expect(html).not.toContain('View all offers');
  });
});
