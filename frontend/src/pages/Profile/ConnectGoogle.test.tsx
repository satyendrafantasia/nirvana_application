import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ConnectGoogle from './ConnectGoogle';

const customer = {
  id: 42,
  email: 'customer@example.test',
  emailVerified: true,
  phoneVerified: false,
  timezone: 'UTC',
  marketingOptIn: false,
  loyaltyPoints: 0
};

function render(recentEmailLink: boolean, email: string | null = null) {
  const qc = new QueryClient();
  qc.setQueryData(['firebase-google-config'], () => async () => 'google-token');
  qc.setQueryData(['google-link', customer.id], { customer: true, recentEmailLink, email });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ConnectGoogle account={customer} />
    </QueryClientProvider>
  );
}

describe('Connect Google for an email-link customer', () => {
  it('offers the Google chooser immediately after a recent verification', () => {
    expect(render(true)).toContain('Choose Google account');
  });
  it('explains which address receives the fresh link', () => {
    expect(render(false)).toContain('Verify customer@example.test by email link');
  });
  it('shows the connected identity after linking', () => {
    expect(render(false, 'chosen@example.test')).toContain(
      'Google connected as chosen@example.test'
    );
  });
});
