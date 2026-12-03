import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SpaGallery, { galleryPhotos } from './SpaGallery';
import { packagePhotoId, treatmentPhotoId } from './treatmentPhotos';
import ServiceCard from './ServiceCard';

describe('treatment photos', () => {
  it('matches common treatments by name', () => {
    expect(treatmentPhotoId('Traditional Thai Massage')).toBe(6186750);
    expect(treatmentPhotoId('Swedish Massage 60')).toBe(6629608);
    expect(treatmentPhotoId('Deep Tissue Massage')).toBe(5240678);
    expect(treatmentPhotoId('Hot Stone Therapy')).toBe(6187652);
    expect(treatmentPhotoId('Foot Reflexology')).toBe(19695978);
    expect(treatmentPhotoId('Couples Aromatherapy')).toBe(19695952);
    expect(treatmentPhotoId('Head and Shoulder Massage')).toBe(6629556);
    expect(treatmentPhotoId('Hydrating Facial')).toBe(37229301);
  });
  it('gives other treatments a stable general massage photo', () => {
    expect(treatmentPhotoId('Balinese Massage', '7')).toBe(treatmentPhotoId('Balinese Massage', '7'));
    expect(typeof treatmentPhotoId('Signature Ritual', '9')).toBe('number');
  });
  it('gives package tiers their own photo', () => {
    expect(new Set([packagePhotoId('Silver', 'a'), packagePhotoId('GOLD', 'b'), packagePhotoId('platinum', 'c')]).size).toBe(3);
  });
  it('shows the photo and a whole-rupee price on a service card', () => {
    const html = renderToStaticMarkup(
      <ServiceCard service={{ id: '1', name: 'Swedish Massage', durationMinutes: 60, price: 2000, currency: 'INR' }} />
    );
    expect(html).toContain('pexels-photo-6629608');
    expect(html).toContain('₹2,000<');
    expect(html).toContain('60 mins');
  });
});

describe('spa gallery', () => {
  const google = {
    id: 'p', source: 'stored',
    photos: [{ name: 'places/p/photos/abc', authorAttributions: [{ displayName: 'Asha', uri: 'https://maps.google.com/x' }] }]
  } as never;
  it('puts the spa’s own photos first, then Google’s, without repeats or the placeholder', () => {
    const photos = galleryPhotos('5', 'a.jpg', ['a.jpg', 'b.jpg'], google);
    expect(photos.map((p) => p.kind)).toEqual(['own', 'own', 'google']);
    expect(photos[2].src).toContain('/api/spas/5/google-photos/abc/image');
    expect(galleryPhotos('5', undefined, [], undefined)).toEqual([]);
  });
  it('shows a mosaic with "+N more" past five photos', () => {
    const images = ['1', '2', '3', '4', '5', '6', '7'].map((n) => `https://example.com/${n}.jpg`);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <SpaGallery spaId="5" name="Lotus" images={images} googleLinked={false} />
      </QueryClientProvider>
    );
    expect(html).toContain('7 photos');
    expect(html).toContain('data-count="5"');
    expect(html).toContain('+2 more');
    expect(html).toContain('View full gallery');
  });
  it('asks before showing Google photos, rather than fetching them on its own', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <SpaGallery spaId="5" name="Lotus" images={[]} googleLinked />
      </QueryClientProvider>
    );
    expect(html).toContain('Show photos from Google');
    expect(html).not.toContain('has not added photos yet');
  });
  it('says so when a spa has no photos', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <SpaGallery spaId="5" name="Lotus" images={[]} googleLinked={false} />
      </QueryClientProvider>
    );
    expect(html).toContain('has not added photos yet');
  });
});
