import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import AdminDashboard, { BookingsChart, change, formatMetric } from './AdminDashboard';
import { isAppRoute } from '../../seo/routes';
import { ADMIN_MENU } from '../../components/layout/FeatureMenu';

function render(node: React.ReactNode, roles = ['ROLE_ADMIN']) {
  const auth = {
    user: { id: '1', firstName: 'A', lastName: 'D', email: 'a@example.test', roles },
    token: 't', isLoading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(),
    hydrateUser: vi.fn(), setUser: vi.fn(), acceptAuth: vi.fn()
  };
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth as never}>
        <StaticRouter location="/admin/dashboard">{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

describe('admin dashboard', () => {
  it('is for admins, first in the admin menu, and reloads at its address', () => {
    expect(render(<AdminDashboard />, ['ROLE_SPA_OWNER'])).toContain('Admin access required');
    const html = render(<AdminDashboard />);
    for (const text of ['Dashboard', 'Today', 'Last 7 days', 'This month', 'Last 30 days']) expect(html).toContain(text);
    expect(isAppRoute('/admin/dashboard')).toBe(true);
    expect(ADMIN_MENU[0].items[0].to).toBe('/admin/dashboard');
  });
  it('says whether a change is good news', () => {
    expect(change({ key: 'bookings', label: '', unit: 'COUNT', value: 12, previous: 10 })).toEqual({ text: '+20%', tone: 'good' });
    expect(change({ key: 'refunded', label: '', unit: 'MONEY', value: 5000, previous: 2500 }).tone).toBe('bad');
    expect(change({ key: 'cancelRate', label: '', unit: 'PERCENT', value: 4, previous: 6 })).toEqual({ text: '−2.0 pts', tone: 'good' });
    expect(change({ key: 'bookings', label: '', unit: 'COUNT', value: 3, previous: 0 }).text).toBe('+3');
    expect(change({ key: 'bookings', label: '', unit: 'COUNT', value: 3, previous: 3 }).tone).toBe('flat');
    expect(formatMetric('MONEY', 1234500)).toContain('12,345');
  });
  it('draws a bar per day with its count, and describes the chart for screen readers', () => {
    const html = render(<BookingsChart days={[
      { day: '2026-11-28', bookings: 4, valueCents: 600000 },
      { day: '2026-11-29', bookings: 0, valueCents: 0 },
      { day: '2026-11-30', bookings: 2, valueCents: 300000 }
    ]} />);
    expect(html).toContain('role="img"');
    expect(html).toContain('height:100%');
    expect(html).toContain('height:50%');
    expect(html).toMatch(/30 Nov: 2 bookings/);
    expect(html).toContain('Show as table');
  });
});
