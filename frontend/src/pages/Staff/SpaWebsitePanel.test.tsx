import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SpaWebsitePanel, { type SpaWebsiteStatus } from './SpaWebsitePanel';

const status: SpaWebsiteStatus = {
  configured: true, running: false, stoppedReason: "Finished: every spa's website has been read.", model: 'claude-opus-5-5',
  workers: 4, busyWorkers: 0, spasWithWebsite: 50, spasDone: 30, spasWaiting: 12, spasNoInfo: 4, spasMismatch: 2, spasFailed: 2,
  inputTokens: 1_200_000, outputTokens: 90_000, estimatedUsd: 6.6
};

function render(s: SpaWebsiteStatus) {
  const qc = new QueryClient();
  qc.setQueryData(['google-data', 'websites'], s);
  return renderToStaticMarkup(<QueryClientProvider client={qc}><SpaWebsitePanel /></QueryClientProvider>);
}

describe('Spa website reader panel', () => {
  it('shows progress, outcomes and what Claude has cost', () => {
    const html = render(status);
    expect(html).toContain('Read spa websites');
    expect(html).toContain('30 of 50 spas with a website shown on their page');
    expect(html).toContain('12 to go');
    expect(html).toContain('2 linked to another business');
    expect(html).toContain('about $6.60 so far');
    expect(html).toContain('($0.174 a spa)');
    expect(html).toContain('Try failed websites again');
  });

  it('asks for the API key before it can start, and can be paused while reading', () => {
    expect(render({ ...status, configured: false })).toContain('Set ANTHROPIC_API_KEY');
    const running = render({ ...status, running: true, busyWorkers: 3 });
    expect(running).toContain('Pause websites');
    expect(running).toContain('3 of 4 at a time');
  });
});
