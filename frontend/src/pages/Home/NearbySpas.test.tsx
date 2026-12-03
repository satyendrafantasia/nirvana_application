import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import NearbySpas, { locationProblem, nearestSpas, NEARBY_LIMIT } from './NearbySpas';
import type { Spa } from '../../types/spa';

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<StaticRouter location="/">{node}</StaticRouter>);

describe('nearby spas on the home page', () => {
  it('offers the location button with a privacy note, and promises only bookable spas', () => {
    const html = render(<NearbySpas />);
    expect(html).toContain('Spas near you');
    expect(html).toContain('Show spas near me');
    expect(html).toContain('spas you can book on Nirvana');
    expect(html).toContain('is not saved');
    expect(html).not.toContain('Google');
    expect(html).not.toContain('/auth/login');
  });

  it('searches Nirvana’s catalogue by distance, widening the circle until it finds spas', async () => {
    const spa = { id: '9', name: 'Lotus', address: '1 Lane', distanceKm: 12 } as Spa;
    const search = vi.fn(async (params: Record<string, string | number | undefined>) => (params.radiusKm === 15 ? [spa] : []));
    expect(await nearestSpas(12.97, 77.6, search)).toEqual({ spas: [spa], radiusKm: 15 });
    expect(search.mock.calls.map(([p]) => p.radiusKm)).toEqual([5, 15]);
    expect(search.mock.calls[0][0]).toEqual({ sort: 'distance', centerLat: 12.97, centerLon: 77.6, radiusKm: 5, size: NEARBY_LIMIT });
  });

  it('reports the widest circle when no spa is near', async () => {
    const search = vi.fn(async () => [] as Spa[]);
    expect(await nearestSpas(0, 0, search)).toEqual({ spas: [], radiusKm: 40 });
    expect(search).toHaveBeenCalledTimes(3);
  });

  it('explains each kind of location failure', () => {
    expect(locationProblem(1)).toMatch(/permission is blocked/);
    expect(locationProblem(3)).toMatch(/too long/);
    expect(locationProblem(2)).toMatch(/unavailable/);
  });
});
