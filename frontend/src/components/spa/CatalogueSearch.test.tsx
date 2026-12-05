import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CatalogueSearch from './CatalogueSearch';

const render = (node: React.ReactNode, options?: unknown) => {
  const qc = new QueryClient();
  if (options) qc.setQueryData(['search-options'], options);
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
};

describe('spa search', () => {
  it('combines spa and treatment with a separate editable location', () => {
    const html = render(<CatalogueSearch onSearch={vi.fn()} />);
    expect(html).toContain('Treatment or spa name');
    expect(html.indexOf('id="search-term"')).toBeLessThan(html.indexOf('id="search-city"'));
    for (const t of ['Use my location', 'e.g. Sector 46, Gurgaon', 'Filters (0)', 'Lowest treatment price'])
      expect(html).toContain(t);
  });
  it('suggests cities and popular treatments, and keeps what was searched', () => {
    const html = render(<CatalogueSearch params={new URLSearchParams('city=Jaipur&maxPrice=2000')} onSearch={vi.fn()} onNearby={vi.fn()} />,
      { cities: [{ name: 'Jaipur', spas: 120 }], treatments: [{ name: 'Swedish massage', spas: 40 }] });
    expect(html).toContain('<option value="Jaipur">120 spas</option>');
    expect(html).toContain('Popular:');
    expect(html).toContain('Swedish massage');
    expect(html).toContain('value="Jaipur"');
    expect(html).toContain('Clear all');
  });
  it('offers a clear button only in boxes that have text', () => {
    const html = render(<CatalogueSearch params={new URLSearchParams('city=Gurgaon')} onSearch={vi.fn()} onNearby={vi.fn()} />);
    expect(html).toContain('aria-label="Clear area or city"');
    expect(html).not.toContain('aria-label="Clear spa"');
    expect(html).not.toContain('aria-label="Clear treatment"');
  });
  it('keeps search usable when the suggestions payload has no lists', () => {
    const html = render(<CatalogueSearch onSearch={vi.fn()} onNearby={vi.fn()} />, []);
    expect(html).toContain('id="search-city"');
    expect(html).not.toContain('Popular:');
  });
});
