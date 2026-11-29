import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import FeatureMenu, { ADMIN_MENU, canSee } from '../../components/layout/FeatureMenu';
import { isFinance, isOps, isSupport } from '../../auth/roles';
import AdminReviews, { ModerationCard } from './AdminReviews';
import AdminAudit from './AdminAudit';
import AdminBroadcasts from './AdminBroadcasts';
import { IntegrationCard } from './AdminIntegrations';
import ReportReview from '../../components/reviews/ReportReview';
import CatalogueSearch from '../../components/spa/CatalogueSearch';
import Exports from '../../components/admin/Exports';
import { isAppRoute } from '../../seo/routes';

function render(node: React.ReactNode, roles: string[] | null = ['ROLE_ADMIN']) {
  const auth = {
    user: roles ? { id: '1', firstName: 'A', lastName: 'D', email: 'a@example.test', roles } : null,
    token: roles ? 't' : null, isLoading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(),
    hydrateUser: vi.fn(), setUser: vi.fn(), acceptAuth: vi.fn()
  };
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth as never}>
        <StaticRouter location="/admin">{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

describe('platform team roles', () => {
  it('gives support and finance their own part of the admin menu', () => {
    expect(isSupport(['ROLE_SUPPORT']) && !isFinance(['ROLE_SUPPORT'])).toBe(true);
    expect(isFinance(['ROLE_FINANCE']) && !isSupport(['ROLE_FINANCE'])).toBe(true);
    expect(isOps(['ROLE_SPA_OWNER'])).toBe(false);
    const support = render(<FeatureMenu />, ['ROLE_SUPPORT']);
    for (const page of ['/admin/dashboard', '/admin/bookings', '/admin/reviews', '/admin/support', '/admin/users'])
      expect(support).toContain(`href="${page}"`);
    for (const page of ['/admin/payouts', '/admin/audit', '/admin/integrations', '/admin/broadcasts'])
      expect(support).not.toContain(`href="${page}"`);
    const finance = render(<FeatureMenu />, ['ROLE_FINANCE']);
    expect(finance).toContain('href="/admin/payouts"');
    expect(finance).not.toContain('href="/admin/reviews"');
    expect(render(<FeatureMenu />, ['ROLE_SPA_OWNER'])).not.toContain('>Admin<');
    const admin = ADMIN_MENU.flatMap((g) => g.items);
    expect(admin.every((i) => canSee(i.need, ['ROLE_ADMIN']))).toBe(true);
    for (const page of ['/admin/reviews', '/admin/audit', '/admin/integrations', '/admin/broadcasts'])
      expect(isAppRoute(page)).toBe(true);
  });
});

describe('admin tools', () => {
  it('moderates a reported review with a reason', () => {
    const html = render(<ModerationCard review={{ id: 4, spaId: 7, spaName: 'Lotus Spa', bookingId: 9, guest: 'Asha', rating: 1,
      text: 'Terrible people', visible: true, reports: 2, reportReasons: 'Abusive' }} />);
    for (const t of ['Lotus Spa', '2 reports', 'Reported for: Abusive', 'Hide review']) expect(html).toContain(t);
    expect(html).toMatch(/disabled=""[^>]*>Hide review/);
    expect(render(<AdminReviews />, ['ROLE_FINANCE'])).toContain('Support access required');
  });
  it('keeps the audit log, integrations and broadcasts to full admins', () => {
    expect(render(<AdminAudit />, ['ROLE_SUPPORT'])).toContain('Admin access required');
    expect(render(<AdminBroadcasts />, ['ROLE_SUPPORT'])).toContain('Admin access required');
    expect(render(<AdminBroadcasts />)).toContain('Broadcast to spas');
    const card = render(<IntegrationCard i={{ key: 'email', name: 'Email', purpose: 'Booking emails', state: 'WARNING',
      detail: 'Sending', sent24h: 10, failed24h: 3 }} />);
    expect(card).toContain('Needs attention');
    expect(card).toContain('3 failed');
  });
  it('offers refunds and payouts exports to finance only', () => {
    expect(render(<Exports />, ['ROLE_SUPPORT'])).not.toContain('Refunds');
    expect(render(<Exports />, ['ROLE_FINANCE'])).toContain('Refunds (by request day)');
  });
});

describe('guest side', () => {
  it('lets signed-in guests report a review, and search for spas open now', () => {
    expect(render(<ReportReview reviewId={3} />, null)).toBe('');
    expect(render(<ReportReview reviewId={3} />, ['ROLE_USER'])).toContain('Report');
    const form = render(<CatalogueSearch params={new URLSearchParams('openNow=true')} onSearch={vi.fn()} onNearby={vi.fn()} />);
    expect(form).toMatch(/aria-pressed="true"[^>]*>.*Open now/);
  });
});
