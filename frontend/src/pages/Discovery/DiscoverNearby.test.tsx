import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DiscoverNearby, { DISCOVER_PAGE_SIZE, spasAround } from './DiscoverNearby';

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <StaticRouter location="/discover">{node}</StaticRouter>
    </QueryClientProvider>
  );

describe('discover nearby', () => {
  it('offers a location search of Nirvana spas, with no Google search', () => {
    const html = render(<DiscoverNearby />);
    expect(html).toContain('Discover spas around you');
    expect(html).toContain('Show spas near me');
    expect(html).toContain('Every spa here can be booked online');
    expect(html).toContain('is not saved');
    expect(html).not.toContain('Google');
  });

  it('asks Nirvana’s catalogue for one page of spas around a point, nearest first', async () => {
    const search = vi.fn(async () => ({ spas: [], page: 1, total: 0, totalPages: 0, location: undefined, note: undefined }));
    await spasAround({ latitude: 12.9, longitude: 77.6 }, 25, 1, search);
    expect(search).toHaveBeenCalledWith({ sort: 'distance', centerLat: 12.9, centerLon: 77.6, radiusKm: 25, page: 1, size: DISCOVER_PAGE_SIZE });
  });
});
