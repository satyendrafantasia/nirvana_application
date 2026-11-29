import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import AdminBookings, { BookingPanel, type BookingDetail } from './AdminBookings';
import SavedSpas from '../Profile/SavedSpas';
import SaveSpaButton from '../../components/spa/SaveSpaButton';
import { isAppRoute } from '../../seo/routes';
import { ADMIN_MENU, ACCOUNT_MENU } from '../../components/layout/FeatureMenu';

function render(node: React.ReactNode, roles = ['ROLE_ADMIN'], signedIn = true) {
  const auth = {
    user: signedIn ? { id: '1', firstName: 'A', lastName: 'D', email: 'a@example.test', roles } : null,
    token: signedIn ? 't' : null,
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    hydrateUser: vi.fn(),
    setUser: vi.fn(),
    acceptAuth: vi.fn()
  };
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth as never}>
        <StaticRouter location="/admin/bookings">{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

const booking: BookingDetail = {
  id: 55,
  reference: 'ABC123',
  status: 'CONFIRMED',
  startTs: '2026-12-02T09:30:00Z',
  endTs: '2026-12-02T10:30:00Z',
  paymentMode: 'ONLINE',
  priceCents: 250000,
  paidOnlineCents: 250000,
  refundedCents: 0,
  currency: 'INR',
  spaId: 7,
  spaName: 'Lotus Spa',
  customerName: 'Asha Rao',
  customerPhone: '+919876543210',
  serviceName: 'Deep tissue',
  spaReply: 'PENDING',
  payments: [{ id: 1, gateway: 'RAZORPAY', status: 'CAPTURED', amountCents: 250000, refundedCents: 0, currency: 'INR' }],
  refunds: [],
  history: [],
  refundableCents: 250000,
  actions: ['approve', 'decline', 'move', 'cancel', 'refund']
};

describe('admin bookings', () => {
  it('is for admins, linked from the admin menu, and reloads at its address', () => {
    expect(render(<AdminBookings />, ['ROLE_SPA_OWNER'])).toContain('Admin access required');
    const html = render(<AdminBookings />);
    expect(html).toContain('Every booking at every spa');
    expect(html).toContain('By spa');
    expect(html).toContain('Waiting for the spa to accept');
    expect(isAppRoute('/admin/bookings')).toBe(true);
    expect(ADMIN_MENU.flatMap((g) => g.items.map((i) => i.to))).toContain('/admin/bookings');
  });
  it('shows a booking with the actions open to it, and a way into the spa desk', () => {
    const html = render(<BookingPanel booking={booking} />);
    for (const text of ['ABC123', 'Lotus Spa', 'Asha Rao', '+919876543210', 'Accept for the spa', 'Decline for the spa',
      'Change time', 'Cancel booking', 'Refund', '/owner/bookings?spa=7', 'Still refundable'])
      expect(html).toContain(text);
    expect(html).not.toContain('Mark completed');
  });
  it('offers nothing it would refuse', () => {
    const html = render(<BookingPanel booking={{ ...booking, status: 'CANCELLED', actions: [] }} />);
    expect(html).toContain('Nothing can be changed on this booking now.');
    expect(html).not.toContain('Cancel booking');
  });
});

describe('saved spas', () => {
  it('has its own page in the account menu', () => {
    expect(render(<SavedSpas />, ['ROLE_USER'])).toContain('Saved spas');
    expect(isAppRoute('/me/saved')).toBe(true);
    expect(ACCOUNT_MENU.map((i) => i.to)).toContain('/me/saved');
  });
  it('shows a save button on the spa page, even to visitors', () => {
    expect(render(<SaveSpaButton spaId="7" />, [], false)).toContain('Save spa');
    expect(render(<SaveSpaButton spaId="7" />, ['ROLE_USER'])).toContain('aria-pressed="false"');
  });
});
