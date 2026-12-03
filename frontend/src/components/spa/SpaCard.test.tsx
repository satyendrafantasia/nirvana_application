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
const render = (s: Spa, showAction?: boolean) =>
  renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><StaticRouter location="/spas"><SpaCard spa={s} showAction={showAction} /></StaticRouter></QueryClientProvider>);

describe('spa search card', () => {
  it('offers Book now with the starting price, instead of an "Instant booking" note', () => {
    const html = render(spa);
    expect(html).toContain('Book now');
    expect(html).toContain('href="/spas/7#services"');
    expect(html).toContain('From <span class="block text-lg font-semibold tracking-tight text-primary-900">₹1,299</span>');
    expect(html).not.toContain('Instant booking');
    expect(html).not.toContain('View details');
  });
  it('shows a short location, with the full address on hover', () => {
    const html = render(spa);
    expect(html).toContain('Sector Alpha II · Greater Noida');
    expect(html).toContain('title="Shop No-123, 2nd Floor');
    expect(html).toContain('href="/spas/7"');
  });
  it('fits the button to how the spa takes bookings, and can leave it out', () => {
    expect(bookLabel('REQUEST')).toBe('Request to book');
    expect(bookLabel('ENQUIRY')).toBe('Enquire');
    expect(bookLabel(undefined)).toBe('Book now');
    expect(render(spa, false)).not.toContain('Book now');
  });
  it('falls back to the city alone', () => {
    expect(locationLine(undefined, 'Jaipur')).toBe('Jaipur');
    expect(locationLine('Jaipur', 'jaipur')).toBe('Jaipur');
    expect(locationLine('Bandra West', 'Mumbai')).toBe('Bandra West · Mumbai');
  });
});
