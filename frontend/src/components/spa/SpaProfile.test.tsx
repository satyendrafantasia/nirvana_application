import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SpaProfile, { directionsUrl, embedUrl } from './SpaProfile';
import { placeProfile } from '../../pages/Discovery/PlacePage';
import { spaProfile } from '../../pages/SpaDetails/SpaDetails';
import { AuthContext } from '../../contexts/AuthContext';
import { BookingProvider } from '../../contexts/BookingContext';

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth(false)}>
        <StaticRouter location="/discover/places/abc">{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );

const place = {
  id: 'ChIJ_test-1',
  displayName: { text: 'Lotus Day Spa' },
  formattedAddress: '12 MG Road, Bengaluru',
  rating: 4.6,
  userRatingCount: 1234,
  businessStatus: 'OPERATIONAL',
  internationalPhoneNumber: '+91 80 5550 1234',
  websiteUri: 'https://lotus.example/',
  editorialSummary: { text: 'A calm day spa with Ayurvedic treatments.' },
  regularOpeningHours: { weekdayDescriptions: ['Monday: 10:00 AM – 9:00 PM'] },
  currentOpeningHours: { openNow: true },
  reviews: [{ name: 'places/x/reviews/1', rating: 5, text: { text: 'Wonderful massage.' } }]
};

const auth = (signedIn: boolean) =>
  ({
    user: signedIn ? { id: '1', email: 'guest@example.test' } : null,
    token: null,
    isLoading: false
  }) as unknown as React.ContextType<typeof AuthContext>;

describe('the spa page', () => {
  const html = render(
    <SpaProfile
      {...placeProfile(place)}
      back={{ to: '/discover', label: 'Search spas' }}
      media={<div />}
    />
  );
  it('shows the spa, its sections, reviews and a way to navigate there', () => {
    expect(html).toContain('Lotus Day Spa');
    expect(html).toContain('A calm day spa with Ayurvedic treatments.');
    expect(html).toContain('Open now');
    for (const id of ['about', 'services', 'packages', 'reviews', 'location'])
      expect(html).toContain(`href="#${id}"`);
    expect(html).toContain('Wonderful massage.');
    expect(html).toContain('Navigate with Google Maps');
    expect(html).toContain('destination_place_id=ChIJ_test-1');
  });
  it('puts why guests choose the spa just before reviews, and visit tips just before location', () => {
    const page = render(
      <SpaProfile {...placeProfile(place)} back={{ to: '/discover', label: 'Search spas' }} media={<div />}
        highlights={<section id="why-choose" />} visitTips={<section id="visit-tips" />} />
    );
    const at = (id: string) => page.indexOf(`id="${id}"`);
    expect(at('packages')).toBeLessThan(at('why-choose'));
    expect(at('why-choose')).toBeLessThan(at('reviews'));
    expect(at('reviews')).toBeLessThan(at('visit-tips'));
    expect(at('visit-tips')).toBeLessThan(at('location'));
  });
  it('keeps the phone number out of the page until more details are opened', () => {
    expect(html).toContain('View more details');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('5550');
    expect(html).not.toContain('tel:');
  });
  it('says plainly that a spa not yet on Nirvana has no menu or packages here', () => {
    expect(html).toContain('has not published its treatments and prices on Nirvana yet');
    expect(html).toContain('has not published its packages on Nirvana yet');
    expect(html).not.toContain('Buy package');
  });
  it('turns on services and packages only for a place linked to a Nirvana spa', () => {
    expect(placeProfile(place).spaId).toBeUndefined();
    expect(placeProfile({ ...place, nirvanaSpaId: 42 }).spaId).toBe('42');
  });
  it.each([
    { signedIn: false, mode: undefined, canBook: false },
    { signedIn: false, mode: 'INSTANT', canBook: false },
    { signedIn: true, mode: 'INSTANT', canBook: true },
    { signedIn: true, mode: 'REQUEST', canBook: false },
    { signedIn: true, mode: 'ENQUIRY', canBook: false }
  ])('shows the public menu for signedIn=$signedIn and mode=$mode', ({ signedIn, mode, canBook }) => {
    const qc = new QueryClient();
    qc.setQueryData(['spa-services', '7'], [
      { id: '2', name: 'Swedish Massage', durationMinutes: 60, price: 1999, currency: 'INR' }
    ]);
    if (mode) qc.setQueryData(['booking-policy', '7'], { mode });
    const out = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={auth(signedIn)}>
          <StaticRouter location="/spas/7">
            <BookingProvider>
              <SpaProfile {...placeProfile(place)} spaId="7" back={{ to: '/spas', label: 'All spas' }} media={null} />
            </BookingProvider>
          </StaticRouter>
        </AuthContext.Provider>
      </QueryClientProvider>
    );
    expect(out).toContain('Swedish Massage');
    expect(out).toContain('₹1,999<');
    expect(out).toContain('60 mins');
    expect(out.includes('Book this service')).toBe(canBook);
    expect(out.includes('Request an appointment')).toBe(signedIn && mode === 'REQUEST');
    expect(out.includes('/auth/login?redirect=%2Fspas%2F7%23services')).toBe(!signedIn);
    if (!signedIn) expect(out).not.toContain('Loading booking options');
  });
  it('builds the same page from a Nirvana spa record', () => {
    const profile = spaProfile({
      id: '42',
      name: 'Nirvana Indiranagar',
      address: '100 Feet Road',
      latitude: 12.97,
      longitude: 77.64,
      phone: '+91 80 5550 9999',
      websiteUrl: 'javascript:alert(1)',
      openTimeLocal: '10:00',
      closeTimeLocal: '21:00',
      workingDays: ['MONDAY', 'TUESDAY']
    });
    expect(profile.spaId).toBe('42');
    expect(profile.mapQuery).toBe('12.97,77.64');
    expect(profile.website).toBeUndefined();
    expect(profile.hours?.[0]).toContain('MONDAY, TUESDAY · 10:00 – 21:00');
  });
  it('builds Google Maps links, and a map only when a key is set', () => {
    expect(directionsUrl('Lotus Day Spa, MG Road')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=Lotus%20Day%20Spa%2C%20MG%20Road'
    );
    expect(embedUrl('x', 'ChIJ_test-1')).toBeUndefined();
    expect(embedUrl('x', 'ChIJ_test-1', 'k')).toContain('q=place_id%3AChIJ_test-1');
  });
});
