import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PaymentModeSetting from './PaymentModeSetting';
import OwnerCoupons, { describeCoupon, draftProblem, type OwnerCoupon } from './OwnerCoupons';
import OwnerRefund, { REFUNDABLE_STATES } from './OwnerRefund';

const render = (node: React.ReactNode, client = new QueryClient()) =>
  renderToStaticMarkup(<QueryClientProvider client={client}>{node}</QueryClientProvider>);

const coupon: OwnerCoupon = {
  id: 7,
  code: 'LOTUS20',
  discountType: 'PERCENTAGE',
  percentOff: 20,
  maxDiscountCents: 30000,
  minOrderCents: 100000,
  validFrom: '2026-12-01T00:00:00Z',
  validTo: '2026-12-31T23:59:59Z',
  maxUsesPerUser: 1,
  maxUsesGlobal: 50,
  serviceIds: [3],
  active: true,
  timesUsed: 4,
  state: 'LIVE'
};

describe('how customers pay', () => {
  it('shows the three choices with the saved one selected', () => {
    const client = new QueryClient();
    client.setQueryData(['owner-payment-modes', '1'], { online: false, offline: true, mode: 'AT_SPA' });
    const html = render(<PaymentModeSetting spa="1" />, client);
    for (const text of ['How customers pay', 'Online or at the spa', 'Online only', 'At the spa only', 'Walk-ins, phone bookings'])
      expect(html).toContain(text);
    expect(html).toMatch(/checked="" value="AT_SPA"/);
    // Nothing to save until the owner picks something else.
    expect(html).toMatch(/disabled=""[^>]*>Save payment options/);
  });
  it('waits for the saved setting', () => {
    expect(render(<PaymentModeSetting spa="1" />)).toContain('Loading payment options');
  });
});

describe('discount codes', () => {
  it('describes a code the way a customer reads it', () => {
    expect(describeCoupon(coupon)).toBe('20% off, up to ₹300 on bookings of ₹1,000 or more');
    expect(describeCoupon({ discountType: 'FLAT', amountOffCents: 25000 })).toBe('₹250 off');
  });

  it('checks a draft before it is sent', () => {
    const ok = { code: 'LOTUS20', discountType: 'PERCENTAGE' as const, percent: '20', amount: '', cap: '', minimum: '',
      from: '2026-12-01', to: '2026-12-31', perCustomer: '1', total: '', serviceIds: [], showOnOffers: false };
    expect(draftProblem(ok)).toBe('');
    expect(draftProblem({ ...ok, code: 'a b' })).toContain('letters, digits');
    expect(draftProblem({ ...ok, percent: '95' })).toBe('Choose 1–90% off.');
    expect(draftProblem({ ...ok, discountType: 'FLAT', amount: '' })).toBe('Enter at least ₹1 off.');
    expect(draftProblem({ ...ok, to: '2026-11-30' })).toContain('end date');
  });

  it('lists the spa’s codes with their state, use and treatments', () => {
    const client = new QueryClient();
    client.setQueryData(['owner-coupons', '1'], [coupon, { ...coupon, id: 8, code: 'OLD10', active: false, state: 'OFF', serviceIds: [] }]);
    client.setQueryData(['owner-coupon-services', '1'], [{ id: 3, name: 'Deep tissue massage' }]);
    const html = render(<OwnerCoupons spa="1" />, client);
    for (const text of ['Offers &amp; discounts', 'LOTUS20', 'Live', 'used 4 of 50 times', 'Deep tissue massage', 'OLD10', 'all treatments',
      'Turn off', 'Turn on', 'New code'])
      expect(html).toContain(text);
  });

  it('has an empty state', () => {
    const client = new QueryClient();
    client.setQueryData(['owner-coupons', '1'], []);
    expect(render(<OwnerCoupons spa="1" />, client)).toContain('No discount codes yet.');
  });
});

describe('owner refunds', () => {
  it('is offered only for payments that went through online', () => {
    expect(REFUNDABLE_STATES).toEqual(['CAPTURED', 'COMPLETED', 'PARTIALLY_REFUNDED']);
    expect(REFUNDABLE_STATES).not.toContain('REFUNDED');
  });
  it('shows what was paid and what can still go back', () => {
    const client = new QueryClient();
    client.setQueryData(['owner-refund', '1', 42], {
      paidOnline: true, paidCents: 250000, refundedCents: 50000, availableCents: 200000, currency: 'INR', inProgress: false
    });
    const html = render(<OwnerRefund spa="1" booking={42} />, client);
    for (const text of ['Refund online payment', 'Paid online ₹2,500.00', 'refunded ₹500.00', '₹2,000.00', 'Refund…',
      'come out of your next payout'])
      expect(html).toContain(text);
  });
  it('blocks a second refund while one is in progress', () => {
    const client = new QueryClient();
    client.setQueryData(['owner-refund', '1', 42], {
      paidOnline: true, paidCents: 250000, refundedCents: 0, availableCents: 250000, currency: 'INR', inProgress: true
    });
    const html = render(<OwnerRefund spa="1" booking={42} />, client);
    expect(html).toContain('already in progress');
    expect(html).not.toContain('Refund…');
  });
});
