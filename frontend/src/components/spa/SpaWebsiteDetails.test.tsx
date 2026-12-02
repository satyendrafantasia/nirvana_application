import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SpaWebsiteDetails, { type SpaWebsiteInfo } from './SpaWebsiteDetails';

const info: SpaWebsiteInfo = {
  websiteUrl: 'https://www.lotusspa.example/', checkedAt: '2026-12-01T10:00:00Z',
  summary: 'Thai and Balinese massages in Sector 29.',
  services: [
    { name: 'Swedish massage', category: 'Massage', duration: '60 min', price: '₹2,499', description: '' },
    { name: 'Swedish massage', category: 'Massage', duration: '90 min', price: '₹3,299', description: '' },
    { name: 'Hydra facial', category: 'Facial', duration: '', price: '₹1,999', description: 'Deep cleanse' }
  ],
  memberships: [{ name: 'Gold card', price: '₹15,000', validity: '12 months', includes: '10 massages' }],
  packages: [],
  offers: [{ title: 'Weekday offer', discount: '20% off', code: 'RAIN20', validFrom: '', validUntil: '2099-09-30', conditions: 'Monday to Thursday' }],
  contact: { phones: ['+91 98100 00000'], emails: ['hello@lotusspa.example'], whatsapp: '+91 98100 00000', address: '',
    bookingUrl: 'javascript:alert(1)', instagram: 'https://instagram.com/lotusspa', facebook: '' },
  hours: ['Mon–Sun 10 am – 9 pm'],
  therapists: { genders: ['female'], crossGender: 'Female therapists only for women', notes: '' },
  facilities: ['Steam room', 'Couple room'],
  policies: { cancellation: 'Free up to 4 hours before', advanceBooking: '', gst: 'no', ageLimit: '18+', other: [] },
  paymentMethods: ['UPI', 'Cards'],
  giftCards: { available: 'yes', details: 'Vouchers from ₹1,000' },
  homeService: { available: 'yes', areas: 'Gurugram', details: '' },
  photos: ['https://cdn.lotusspa.example/room.jpg', 'http://insecure.example/x.jpg']
};

/** A read with only the basics. */
const older = { ...info, offers: [], therapists: undefined, facilities: undefined, policies: undefined,
  paymentMethods: undefined, giftCards: undefined, homeService: undefined, photos: undefined };

function render(d: SpaWebsiteInfo | null, own: { ownPhone?: string; ownEmail?: string } = {}) {
  const qc = new QueryClient();
  qc.setQueryData(['spa-website-info', '7'], d);
  return renderToStaticMarkup(<QueryClientProvider client={qc}><SpaWebsiteDetails spaId="7" {...own} /></QueryClientProvider>);
}

describe('Details from the spa website', () => {
  it('lists services by category with prices, plans, offers and hours, and says where they came from', () => {
    const html = render(info);
    expect(html).toContain("From the spa&#x27;s website");
    expect(html).toContain('lotusspa.example');
    expect(html).toContain('please confirm with the spa');
    expect(html).toContain('Swedish massage');
    expect(html).toContain('₹3,299');
    expect(html).toContain('>Facial<');
    expect(html).toContain('Gold card');
    expect(html).toContain('Weekday offer');
    expect(html).toContain('20% off');
    expect(html).toContain('RAIN20');
    expect(html).toContain('Valid until 30');
    expect(html).toContain('Mon–Sun 10 am – 9 pm');
    expect(html).toContain('href="tel:+919810000000"');
    expect(html).toContain('https://wa.me/919810000000');
    expect(html).not.toContain('javascript:');
  });

  it('shows therapists, facilities, policies, payment, gift cards, home service and the site photos', () => {
    const html = render(info);
    expect(html).toContain('Female therapists');
    expect(html).toContain('Female therapists only for women');
    expect(html).toContain('Steam room');
    expect(html).toContain('Free up to 4 hours before');
    expect(html).toContain('GST is added to the prices');
    expect(html).toContain('18+');
    expect(html).toContain('UPI · Cards');
    expect(html).toContain('Vouchers from ₹1,000');
    expect(html).toContain('Areas: Gurugram');
    expect(html).toContain('src="https://cdn.lotusspa.example/room.jpg"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).not.toContain('insecure.example');
  });

  it('shows a read with only the basics without empty sections', () => {
    const html = render(older as SpaWebsiteInfo);
    expect(html).toContain('Swedish massage');
    expect(html).not.toContain('Offers and discounts');
    expect(html).not.toContain('Photos from their website');
  });

  it('leaves out contact details the spa gave Nirvana itself', () => {
    const html = render(info, { ownPhone: '0124 000', ownEmail: 'owner@example.com' });
    expect(html).not.toContain('tel:+919810000000');
    expect(html).not.toContain('hello@lotusspa.example');
  });

  it('shows nothing when no website has been read, or the reply is empty', () => {
    expect(render(null)).toBe('');
    expect(render({} as SpaWebsiteInfo)).toBe('');
    expect(render({ websiteUrl: 'https://x.example/', services: [] } as unknown as SpaWebsiteInfo)).toContain('x.example');
  });
});
