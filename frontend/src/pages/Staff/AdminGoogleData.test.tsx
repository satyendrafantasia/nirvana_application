import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import AdminGoogleData, { areaCount, type CityProgress, type GoogleDataStatus } from './AdminGoogleData';

const status: GoogleDataStatus = {
  configured: true, running: false, scope: 'ALL', autoOnboard: true, creditFloor: 10000, credits: 200000, stoppedReason: null,
  workers: 10, busyWorkers: 0, spasOnboarded: 0, spasWithListing: 0, spasDone: 0, spasNotFound: 0, spasFailed: 0, reviewsStored: 0,
  pagesPlanned: 0, pagesDone: 0, pagesFailed: 0, leadsCreated: 0, leadsTotal: 0
};
const city = (over: Partial<CityProgress>): CityProgress => ({
  name: 'Gurugram', tier: 1, lat: 28.46, lng: 77.05, radiusKm: 10, areaKm: 4, custom: false,
  pagesPlanned: 0, pagesDone: 0, pagesFailed: 0, pagesPending: 0, leadsCreated: 0, spasOnboarded: 0, spasListed: 0,
  priority: 0, details: false, ...over
});

function render(roles: string[], cities: CityProgress[] = []) {
  const qc = new QueryClient();
  qc.setQueryData(['google-data'], status);
  qc.setQueryData(['google-data', 'cities'], cities);
  const auth = {
    user: { id: '1', firstName: 'Test', lastName: 'User', email: 'test@example.test', roles },
    token: 'test', isLoading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), hydrateUser: vi.fn(), setUser: vi.fn(), acceptAuth: vi.fn()
  };
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={auth}>
        <StaticRouter location="/admin/google-data"><AdminGoogleData /></StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

describe('Google data admin', () => {
  it('divides a city into the same areas as the server', () => {
    expect(areaCount(10, 4)).toBe(29);
    expect(areaCount(10, 2)).toBe(97);
    expect(areaCount(5, 4)).toBe(9);
  });

  it('is for admins only', () => {
    expect(render(['ROLE_SPA_OWNER'])).toContain('Admin access required');
  });

  it('lets an admin import a city or area and see each city', () => {
    const html = render(['ROLE_PLATFORM_ADMIN'], [
      city({ spasListed: 120 }),
      city({ name: 'Rishikesh', tier: 3, radiusKm: 4, pagesPlanned: 20, pagesDone: 20, leadsCreated: 14, spasOnboarded: 14 }),
      city({ name: 'Sector 29, Gurugram', tier: 0, custom: true, radiusKm: 3, pagesPlanned: 18, pagesDone: 4, pagesPending: 14, priority: 2 })
    ]);
    expect(html).toContain('Import a city or area');
    expect(html).toContain('2 km areas (crowded centres, finds more)');
    expect(html).toContain('Search all cities');
    expect(html).toContain('aria-label="Import Gurugram"');
    expect(html).toContain('Not started');
    // A finished city can be searched again; one being imported has no button.
    expect(html).toContain('aria-label="Search again Rishikesh"');
    expect(html).toContain('14 found, 14 listed');
    expect(html).toContain('Holiday town');
    expect(html).toContain('Importing');
    expect(html).not.toContain('aria-label="Import Sector 29, Gurugram"');
  });
});
