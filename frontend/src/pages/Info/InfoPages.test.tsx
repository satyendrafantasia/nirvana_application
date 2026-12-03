import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CorporatePage, FaqPage, PartnersPage, RefundPolicyPage } from './InfoPages';
import { CityPage, OffersPage, TreatmentPage, offerTerms } from './Explore';
import { TREATMENTS } from './exploreData';
import { pageMeta } from '../../seo/pages';

const render = (node: React.ReactNode, path = '/', pattern = '*') =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path={pattern} element={node} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

describe('help and company pages', () => {
  it('renders each page with its heading', () => {
    expect(render(<RefundPolicyPage />)).toContain('Cancellation &amp; refund policy');
    expect(render(<FaqPage />)).toContain('faq-item');
    expect(render(<PartnersPage />)).toContain('Live in four steps');
    expect(render(<CorporatePage />)).toContain('<h1');
    expect(render(<OffersPage />)).toContain('Spa offers and discount codes');
  });

  it('shows city and treatment pages, and a 404 for unknown treatments', () => {
    expect(render(<CityPage />, '/cities/gurugram', '/cities/:city')).toContain('Spas in Gurugram');
    expect(render(<CityPage />, '/cities/new-town', '/cities/:city')).toContain('Spas in New Town');
    expect(render(<TreatmentPage />, '/treatments/facial', '/treatments/:treatment')).toContain('<h1>Facial</h1>');
    expect(render(<TreatmentPage />, '/treatments/unknown', '/treatments/:treatment')).toContain('Page not found');
  });

  it('describes offers in plain words', () => {
    const base = { code: 'LOTUS20', validTo: '2026-12-31T18:29:59Z', spaId: 1, spaName: 'Lotus', someTreatmentsOnly: false };
    expect(offerTerms({ ...base, discountType: 'PERCENTAGE', percentOff: 20, maxDiscountCents: 30000 }))
      .toEqual({ headline: '20% off', terms: ['Up to ₹300', 'All treatments'] });
    expect(offerTerms({ ...base, discountType: 'FLAT', amountOffCents: 20000, minOrderCents: 150000, someTreatmentsOnly: true }))
      .toEqual({ headline: '₹200 off', terms: ['Bookings of ₹1,500 or more', 'Selected treatments'] });
  });

  it('gives every treatment guide its own title', () => {
    for (const t of TREATMENTS) expect(pageMeta['/treatments/' + t.slug]?.title).toBe(t.name);
  });
});
