import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import ClaimInvite, { ClaimDone, ConfirmClaim, SignInChoices, closedMessage, type InviteView } from './ClaimInvite';
import { ChecklistView, STEPS, type ChecklistSteps } from './ClaimChecklist';

const view: InviteView = {
  status: 'VALID',
  spaName: 'Lotus Day Spa',
  city: 'Bengaluru',
  address: '12 MG Road',
  maskedPhone: '+••••••••1234',
  invitedPhone: '+919876501234',
  termsVersion: 'partner-2026-11',
  declaration: 'I own or am authorised to manage this spa.'
};

function render(node: React.ReactNode, signedIn = false, location = '/owner/claim/invite/abc') {
  const auth = {
    user: signedIn ? { id: '7', firstName: 'Asha', lastName: 'Rao', email: 'a@example.test', roles: ['ROLE_USER'] } : null,
    token: signedIn ? 't' : null,
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    hydrateUser: vi.fn(),
    setUser: vi.fn(),
    acceptAuth: vi.fn()
  };
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth}>
        <StaticRouter location={location}>{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

describe('claim invite landing page', () => {
  it('shows a loading state while the invite is fetched', () => {
    expect(render(<ClaimInvite />)).toContain('Loading your invite');
  });

  it('offers phone sign-in to the invited number, sign-up and password sign-in, all returning to the invite', () => {
    const html = render(<SignInChoices view={view} path="/owner/claim/invite/abc" />);
    expect(html).toContain('Sign in with a code to +••••••••1234');
    expect(html).toContain('href="/auth/otp?redirect=%2Fowner%2Fclaim%2Finvite%2Fabc"');
    expect(html).toContain('href="/owner/signup?redirect=%2Fowner%2Fclaim%2Finvite%2Fabc"');
    expect(html).toContain('href="/owner/login?redirect=%2Fowner%2Fclaim%2Finvite%2Fabc"');
    // The full number is only kept for the sign-in form, never shown or put in a link.
    expect(html).not.toContain('919876501234');
  });

  it('tells a matching account it gets the spa at once, with name prefilled and terms to accept', () => {
    const html = render(
      <ConfirmClaim view={{ ...view, accountPhoneMatches: true }} defaultName="Asha Rao" pending={false} onSubmit={vi.fn()} />,
      true
    );
    expect(html).toContain('as soon as you confirm');
    expect(html).toContain('value="Asha Rao"');
    expect(html).toContain('I own or am authorised to manage this spa.');
    expect(html).toContain('href="/terms"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Confirm and manage Lotus Day Spa/);
  });

  it('warns another account that its claim will be reviewed', () => {
    const html = render(
      <ConfirmClaim view={{ ...view, accountPhoneMatches: false }} defaultName="" pending={false} error="Too many requests." onSubmit={vi.fn()} />,
      true
    );
    expect(html).toContain('our team will check your claim');
    expect(html).toContain('Too many requests.');
  });

  it('explains used, expired, withdrawn and taken invites', () => {
    expect(closedMessage('USED')).toMatch(/already been used/);
    expect(closedMessage('EXPIRED')).toMatch(/expired/);
    expect(closedMessage('REVOKED')).toMatch(/withdrawn/);
    expect(closedMessage('UNAVAILABLE')).toMatch(/already has an owner/);
    expect(closedMessage('VALID')).toBeNull();
  });

  it('opens the workspace after an approved claim and explains review otherwise', () => {
    const approved = render(<ClaimDone result={{ claimId: 1, spaId: 42, spaName: 'Lotus Day Spa', status: 'APPROVED' }} />);
    expect(approved).toContain('Lotus Day Spa is yours to manage');
    expect(approved).toContain('href="/owner?spa=42"');
    const pending = render(<ClaimDone result={{ claimId: 1, spaId: 42, spaName: 'Lotus Day Spa', status: 'PENDING', reason: 'PHONE_MISMATCH' }} />);
    expect(pending).toContain('Claim sent for review');
    expect(pending).not.toContain('/owner?spa=42');
  });
});

describe('first-login checklist', () => {
  const none = Object.fromEntries(STEPS.map((s) => [s.key, false])) as ChecklistSteps;

  it('links each open step to where it is done, with Done buttons only for steps with working defaults', () => {
    const html = render(<ChecklistView spa="42" steps={{ ...none, photos: true }} onTick={vi.fn()} />, true, '/owner');
    expect(html).toContain('1 of 7 done');
    expect(html).toContain('href="/owner/services?spa=42"');
    expect(html).toContain('href="/owner/therapists?spa=42"');
    expect(html).not.toContain('href="/owner/photos?spa=42"');
    expect(html.match(/>Done<\/button>/g)).toHaveLength(2);
  });

  it('disappears once everything is done', () => {
    const all = Object.fromEntries(STEPS.map((s) => [s.key, true])) as ChecklistSteps;
    expect(render(<ChecklistView spa="42" steps={all} onTick={vi.fn()} />, true, '/owner')).toBe('');
  });
});
