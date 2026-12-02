import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import GooglePhotoPrefetchPanel, { type PhotoPrefetchStatus } from './GooglePhotoPrefetchPanel';

const status: PhotoPrefetchStatus = {
  configured: true, running: false, stoppedReason: 'Finished: every spa in Gurugram, Delhi has its photos.',
  cities: ['Gurugram', 'Delhi', 'Noida'], workers: 2, busyWorkers: 0, credits: 200000, creditFloor: 10000, creditsPerSpa: 35,
  spasInScope: 40, spasDone: 30, spasWaiting: 8, spasFailed: 2, spasNotFound: 0, photosStored: 1200,
  serving: { days: 30, storedLists: 900, googleLists: 100, storedImages: 2900, googleImages: 100, storedShare: 0.95 }
};

function render(s: PhotoPrefetchStatus) {
  const qc = new QueryClient();
  qc.setQueryData(['google-data', 'photos'], s);
  return renderToStaticMarkup(<QueryClientProvider client={qc}><GooglePhotoPrefetchPanel /></QueryClientProvider>);
}

describe('Spa photo collection panel', () => {
  it('shows progress for the configured cities and the share served without Google', () => {
    const html = render(status);
    expect(html).toContain('Gurugram, Delhi, Noida');
    expect(html).toContain('Load more photos');
    expect(html).toContain('30 of 40 spas done');
    expect(html).toContain('8 to go');
    expect(html).toContain('35 credits a spa');
    expect(html).toContain('3,800 photo requests served from Nirvana, 200 from Google Places');
    expect(html).toContain('95% saved');
    expect(html).toContain('Try failed photos again');
  });

  it('can be paused while collecting', () => {
    const html = render({ ...status, running: true, busyWorkers: 2, spasFailed: 0 });
    expect(html).toContain('Pause photos');
    expect(html).toContain('2 of 2 requests running');
    expect(html).not.toContain('Try failed photos again');
  });
});
