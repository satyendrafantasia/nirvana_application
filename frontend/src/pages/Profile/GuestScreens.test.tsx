import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import NotificationBell, { ago } from '../../components/layout/NotificationBell';
import Notifications from './Notifications';
import PaymentsRefunds from './PaymentsRefunds';
import MyReviews from './MyReviews';
import Privacy from './Privacy';
import { KycRow } from '../Staff/Administration';
import { SpaProfileCard } from '../Staff/SpaProfiles';
import Coupons, { describe as describeCoupon } from '../Staff/Coupons';
import Corporates from '../Staff/Corporates';
import ContentAdmin from '../Staff/ContentAdmin';
import SpaCalendar from '../Staff/SpaCalendar';
import SpaAnalytics, { RevenueChart } from '../Staff/SpaAnalytics';

function render(node: React.ReactNode, roles: string[] | null = ['ROLE_USER'], seed?: (q: QueryClient) => void) {
  const auth = {
    user: roles ? { id: '1', firstName: 'A', lastName: 'D', email: 'a@example.test', roles } : null,
    token: roles ? 't' : null, isLoading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(),
    hydrateUser: vi.fn(), setUser: vi.fn(), acceptAuth: vi.fn()
  };
  const qc = new QueryClient();
  seed?.(qc);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={auth as never}>
        <StaticRouter location="/">{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

describe('notification bell', () => {
  it('shows the unread count for signed-in guests only', () => {
    expect(render(<NotificationBell />, null)).toBe('');
    const html = render(<NotificationBell />, ['ROLE_USER'], (q) => q.setQueryData(['notifications-unread'], 4));
    expect(html).toContain('Notifications, 4 unread');
    expect(html).toContain('>4<');
    expect(render(<NotificationBell />, ['ROLE_USER'], (q) => q.setQueryData(['notifications-unread'], 150))).toContain('99+');
    expect(render(<NotificationBell />, ['ROLE_USER'], (q) => q.setQueryData(['notifications-unread'], 0))).toContain('aria-label="Notifications"');
  });
  it('says how long ago an update came', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(ago('2026-11-30T11:59:40Z', now)).toBe('just now');
    expect(ago('2026-11-30T11:15:00Z', now)).toBe('45 min ago');
    expect(ago('2026-11-30T07:00:00Z', now)).toBe('5h ago');
  });
});

describe('guest account screens', () => {
  it('lists updates with unread ones marked', () => {
    const html = render(<Notifications />, ['ROLE_USER'], (q) => q.setQueryData(['notifications', 0, 20], {
      notifications: [
        { id: 1, channel: 'EMAIL', status: 'SENT', title: 'Your booking is confirmed', createdAt: '2026-11-29T10:00:00Z' },
        { id: 2, channel: 'SMS', status: 'FAILED', title: 'Reminder', readAt: '2026-11-29T11:00:00Z', createdAt: '2026-11-29T10:00:00Z' }
      ], totalElements: 2, totalPages: 1, page: 0
    }));
    for (const t of ['Your booking is confirmed', 'Unread: ', 'Mark read', 'Mark all as read', 'could not be delivered', 'Text']) expect(html).toContain(t);
  });
  it('lists bookings with their payment details on request', () => {
    const html = render(<PaymentsRefunds />, ['ROLE_USER'], (q) => q.setQueryData(['my-bookings', 0], {
      items: [{ id: '7', reference: 'ABC', spaName: 'Lotus Spa', service: { id: '1', name: 'Massage', durationMinutes: 60 }, slot: '2026-12-01T10:00:00Z',
        status: 'COMPLETED', paymentMode: 'ONLINE', totalCents: 250000, currency: 'INR' }], totalPages: 1
    }));
    for (const t of ['Payments &amp; refunds', 'Lotus Spa', 'paid online', '2,500', 'Payment details']) expect(html).toContain(t);
  });
  it('asks for ratings of finished visits and lists written reviews', () => {
    const html = render(<MyReviews />, ['ROLE_USER'], (q) => {
      q.setQueryData(['my-reviews'], [{ id: 1, bookingId: 8, spaId: 3, spaName: 'Lotus Spa', rating: 5, text: 'Lovely', replyText: 'Thanks!' }]);
      q.setQueryData(['my-bookings', 0], { items: [
        { id: '9', spaName: 'Rose Spa', service: { name: 'Facial' }, slot: '2026-11-20T10:00:00Z', status: 'COMPLETED' },
        { id: '8', spaName: 'Lotus Spa', service: { name: 'Massage' }, slot: '2026-11-10T10:00:00Z', status: 'COMPLETED' }
      ], totalPages: 1 });
    });
    expect(html).toContain('Waiting for your rating');
    expect(html).toContain('Rose Spa');
    expect(html).toContain('Reply from Lotus Spa');
    expect(html.match(/Rate your visit/g)).toHaveLength(1);
  });
  it('shows privacy choices with data download and deletion', () => {
    const html = render(<Privacy />, ['ROLE_USER'], (q) => q.setQueryData(['account'], {
      id: 1, marketingOptIn: false, whatsappUpdates: true, timezone: 'Asia/Kolkata', loyaltyPoints: 0, emailVerified: true, phoneVerified: true
    }));
    for (const t of ['privacy policy', 'Offers and news by email', 'Download my data', 'Delete your account']) expect(html).toContain(t);
  });
});

describe('admin screens', () => {
  it('only approves an imported spa once its details were confirmed', () => {
    const html = render(<KycRow spa={{ id: 5, name: 'Imported Spa', fromLead: true, kycRequestedAt: '2026-11-28T10:00:00Z' }} />, ['ROLE_ADMIN']);
    expect(html).toMatch(/disabled=""[^>]*>Approve and publish/);
    expect(html).toContain('imported from Google');
    expect(render(<KycRow spa={{ id: 6, name: 'Own Spa' }} />, ['ROLE_ADMIN'])).not.toMatch(/disabled=""[^>]*>Approve and publish/);
  });
  it('links each part of a spa profile to its editor', () => {
    const html = render(<SpaProfileCard spa={{ id: 5, name: 'Lotus', active: true, verified: true }} />, ['ROLE_ADMIN']);
    for (const t of ['Live', '/owner/settings?spa=5', '/owner/photos?spa=5', '/owner/onboarding?spa=5']) expect(html).toContain(t);
  });
  it('describes coupons in plain words', () => {
    expect(describeCoupon({ id: 1, code: 'X', discountType: 'PERCENTAGE', percentOff: 20, maxDiscountCents: 50000, minOrderCents: 100000,
      validFrom: '', validTo: '', active: true, timesUsed: 0 })).toBe('20% off (up to ₹500) on ₹1,000+');
    expect(render(<Coupons />, ['ROLE_ADMIN'])).toContain('New coupon');
  });
  it('renders every remaining screen', () => {
    expect(render(<Corporates />, ['ROLE_ADMIN'])).toContain('Corporate partners');
    expect(render(<ContentAdmin />, ['ROLE_ADMIN'])).toContain('Help questions');
    expect(render(<SpaCalendar />, ['ROLE_ADMIN'])).toContain('Booking calendar');
    expect(render(<SpaAnalytics />, ['ROLE_ADMIN'])).toContain('Spa analytics');
    const chart = render(<RevenueChart rows={[{ period: 'Nov', revenueCents: 100000 }, { period: 'Dec', revenueCents: 50000 }]} />);
    expect(chart).toContain('height:100%');
    expect(chart).toContain('height:50%');
  });
});
