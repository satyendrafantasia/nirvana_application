import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SpaCard, { bookLabel, locationLine } from './SpaCard';
import { Spa } from '../../types/spa';

const spa: Spa = {
  id: '7', name: 'Golden Spa Center', city: 'Greater Noida', area: 'Sector Alpha II',
  address: 'Shop No-123, 2nd Floor, Satyam Complex 2, Sector Alpha II, Greater Noida, Uttar Pradesh 201310',
  startingPriceCents: 129900, bookingMode: 'INSTANT'
};
const render = (s: Spa, showAction?: boolean, fromResults = false) =>
  renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><StaticRouter location="/spas"><SpaCard spa={s} showAction={showAction} fromResults={fromResults} /></StaticRouter></QueryClientProvider>);

describe('spa search card', () => {
  it('offers Book now with the starting price, instead of an "Instant booking" note', () => {
    const html = render(spa);
    expect(html).toContain('Book now');
    expect(html).toContain('href="/spas/7#services"');
    expect(html).toContain('From <span class="block text-lg font-semibold tracking-tight text-primary-900">₹1,299</span>');
    expect(html).not.toContain('Instant booking');
    expect(html).not.toContain('View details');
  });
  it('shows the locality once and omits the street address', () => {
    const html = render(spa);
    expect(html).toContain('Sector Alpha II · Greater Noida');
    expect(html).not.toContain('Shop No-123');
    expect(render({...spa, distanceKm: 0.3})).toContain('Sector Alpha II · 0.3 km');
    expect(html).toContain('href="/spas/7"');
  });
  it('fits the button to how the spa takes bookings, and can leave it out', () => {
    expect(bookLabel('REQUEST')).toBe('Request to book');
    expect(bookLabel('ENQUIRY')).toBe('Enquire');
    expect(bookLabel(undefined)).toBe('Book now');
    expect(render(spa, false)).not.toContain('Book now');
  });
  it('shows the discounted treatment and carries its code into booking from search', () => {
    const promoted = { ...spa, bookingOffer: { code: 'SAVE20', serviceId: 42, treatment: 'Deep Tissue',
      currency: 'INR', minutes: 60, priceCents: 200000, savingCents: 40000 } };
    const html = render(promoted, true, true);
    expect(html).toContain('Save ₹400');
    expect(html).toContain('₹1,600');
    expect(html).toContain('Deep Tissue');
    expect(html).toContain('/booking/offer/7/42?code=SAVE20');
    expect(render(promoted)).not.toContain('Book with offer');
  });
  it('labels the review source and only previews slots for instant bookings', () => {
    const menuTreatment = { id: 8, name: 'Foot massage', priceCents: 120000, durationMinutes: 45, currency: 'INR' };
    const google = { ...spa, menuTreatment, googleRating: { stars: 4.6, count: 21 } };
    const html = render(google);
    expect(html).toContain('21 Google reviews');
    expect(html).toContain('45 min');
    expect(html).toContain('Foot massage');
    expect(html).toContain('Checking availability');
    const request = render({ ...google, bookingMode: 'REQUEST', reviewCount: 3, rating: 4 });
    expect(request).toContain('3 Nirvana reviews');
    expect(request).not.toContain('Google reviews');
    expect(request).not.toContain('Checking availability');
  });
  it('falls back to the city alone', () => {
    expect(locationLine(undefined, 'Jaipur')).toBe('Jaipur');
    expect(locationLine('Jaipur', 'jaipur')).toBe('Jaipur');
    expect(locationLine('Bandra West', 'Mumbai')).toBe('Bandra West · Mumbai');
  });
});
