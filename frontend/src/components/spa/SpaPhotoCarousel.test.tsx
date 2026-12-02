import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SpaPhotoCarousel, { carouselPlan, gallerySlides, wasSwipe } from './SpaPhotoCarousel';
import SpaCard from './SpaCard';
import type { GooglePlace } from '../../pages/Discovery/Discovery';
import type { Spa } from '../../types/spa';

const stored: GooglePlace = { id: 'ChIJ1', source: 'stored', photos: [{ name: 'stored-0' }, { name: 'stored-1' }] };
const live: GooglePlace = { id: 'ChIJ1', photos: [{ name: 'places/ChIJ1/photos/AbC', authorAttributions: [{ displayName: 'Asha' }] }] };

function render(ui: React.ReactNode, seed?: (qc: QueryClient) => void) {
  const qc = new QueryClient();
  seed?.(qc);
  return renderToStaticMarkup(<QueryClientProvider client={qc}><StaticRouter location="/spas">{ui}</StaticRouter></QueryClientProvider>);
}
const order = (html: string) => [...html.matchAll(/data-slide="(\w+)"/g)].map(m => m[1]);
const sources = (html: string) => [...html.matchAll(/<img[^>]* src="([^"]+)"/g)].map(m => m[1]);

describe('photo order', () => {
  it("shows the spa's own photos first, cover first and without repeats, then the stored Google photos", () => {
    const slides = gallerySlides('9', 'https://cdn/a.jpg', ['https://cdn/a.jpg', 'https://cdn/b.jpg'], stored);
    expect(slides.map(s => s.kind)).toEqual(['own', 'own', 'google', 'google']);
    expect(slides.map(s => s.src)).toEqual([
      'https://cdn/a.jpg', 'https://cdn/b.jpg', '/api/spas/9/google-photos/stored-0/image', '/api/spas/9/google-photos/stored-1/image'
    ]);
    expect(slides[2]).toMatchObject({ kind: 'google', stored: true });
  });
  it('falls back to the live Google photos, through the spa endpoint, when none are stored', () => {
    const slides = gallerySlides('9', undefined, [], live);
    expect(slides[0]).toMatchObject({ kind: 'own', src: '' }); // the placeholder cover
    expect(slides[1]).toMatchObject({ kind: 'google', stored: false, src: '/api/spas/9/google-photos/AbC/image' });
  });
});

describe('what the carousel fetches', () => {
  const base = { current: 0, reached: 0, ownCount: 1, ownKnown: false, googleDone: false, touched: false, swiped: false };
  it('fetches nothing for a card nobody has touched', () => {
    const plan = carouselPlan(base);
    expect(plan.fetchOwn).toBe(false);
    expect(plan.fetchGoogle).toBe(false);
    expect(plan.placeholder).toBe(true);
  });
  it("reads the spa's own photos on touch, but asks Google only after they are swiped past", () => {
    expect(carouselPlan({ ...base, touched: true }).fetchOwn).toBe(true);
    const known = { ...base, ownKnown: true, ownCount: 3, googleLinked: true, touched: true, swiped: true };
    expect(carouselPlan({ ...known, current: 2 }).fetchGoogle).toBe(false);
    expect(carouselPlan({ ...known, current: 3 }).fetchGoogle).toBe(true);
    expect(carouselPlan({ ...known, current: 3, swiped: false }).fetchGoogle).toBe(false);
    expect(carouselPlan({ ...known, current: 3, googleDone: true }).fetchGoogle).toBe(false);
  });
  it('never asks Google for a spa without a linked listing, and then has nothing more to show', () => {
    const plan = carouselPlan({ ...base, ownKnown: true, googleLinked: false, touched: true, swiped: true, current: 1 });
    expect(plan.fetchGoogle).toBe(false);
    expect(plan.placeholder).toBe(false);
  });
  it('loads only the current and the next photo, and keeps the ones seen', () => {
    const plan = carouselPlan({ ...base, current: 2, reached: 4 });
    expect([0, 4, 5, 6].map(plan.loads)).toEqual([true, true, true, false]);
    expect(carouselPlan(base).loads(2)).toBe(false);
  });
  it('tells a swipe from a tap', () => {
    expect(wasSwipe(2, 3, 0)).toBe(false);
    expect(wasSwipe(40, 2, 0)).toBe(true);
    expect(wasSwipe(0, 0, 120)).toBe(true);
  });
});

describe('carousel', () => {
  it('renders a card with just its cover, a swipe hint, and the cover linking to the spa', () => {
    const spa: Spa = { id: '7', name: 'Golden Spa', address: 'Noida', coverImage: 'https://cdn/c.jpg' };
    const html = render(<SpaCard spa={spa} />);
    expect(order(html)).toEqual(['own', 'loading']);
    expect(sources(html)).toEqual(['https://cdn/c.jpg']);
    expect(html).toContain('snap-x snap-mandatory');
    expect(html).toContain('href="/spas/7"');
    expect(html).not.toContain('/google-photos');
  });
  it('on the spa page, loads the cover and the next photo only', () => {
    const html = render(<SpaPhotoCarousel spaId="9" name="Lotus" cover="https://cdn/a.jpg" images={['https://cdn/a.jpg', 'https://cdn/b.jpg', 'https://cdn/c.jpg']} googleLinked={false} />);
    expect(order(html)).toEqual(['own', 'own', 'own']);
    expect(sources(html)).toEqual(['https://cdn/a.jpg', 'https://cdn/b.jpg']);
    expect(html).toContain('1 / 3');
    expect(html).toContain('aria-label="Next photo"');
    expect(html).not.toContain('aria-label="Previous photo"');
  });
  it('puts the stored Google photos after the spa\'s own, with Google Maps credit', () => {
    const html = render(<SpaPhotoCarousel spaId="9" name="Lotus" cover="https://cdn/a.jpg" images={['https://cdn/a.jpg']} googleLinked />,
      qc => qc.setQueryData(['google-photos', '9'], stored));
    expect(order(html)).toEqual(['own', 'google', 'google']);
    // The first Google photo is next, so it loads; the one after waits for a swipe.
    expect(sources(html)).toEqual(['https://cdn/a.jpg', '/api/spas/9/google-photos/stored-0/image']);
    expect(html).toContain('Google Maps');
    expect(html).toContain('1 / 3');
  });
  it("uses a card's cached spa page photos without fetching anything new", () => {
    const html = render(<SpaPhotoCarousel spaId="9" name="Lotus" cover="https://cdn/a.jpg" href="/spas/9" />,
      qc => qc.setQueryData(['spa', '9'], { id: '9', name: 'Lotus', address: '', images: ['https://cdn/a.jpg', 'https://cdn/b.jpg'], googleListingLinked: false }));
    expect(order(html)).toEqual(['own', 'own']);
  });
  it('keeps live Google image requests idle until navigation, even with a cached photo list', () => {
    const html = render(<SpaPhotoCarousel spaId="9" name="Lotus" images={[]} googleLinked />,
      qc => qc.setQueryData(['google-photos', '9'], live));
    expect(order(html)).toEqual(['own', 'google']);
    expect(sources(html)).not.toContain('/api/spas/9/google-photos/AbC/image');
    expect(html).toContain('Asha');
  });
});
