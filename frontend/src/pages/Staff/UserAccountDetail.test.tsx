import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient } from '@tanstack/react-query';
import UserAccountDetail, { AccountActions, ActivityCards, HistoryList, ProfileCard } from './UserAccountDetail';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { account, render } from './userAdminTestUtils';
import { Route, Routes } from 'react-router-dom';
import type { UserActivity } from './userAdmin';

const routed = (
  <Routes>
    <Route path="/admin/users/:id" element={<UserAccountDetail />} />
  </Routes>
);

const activity: UserActivity = {
  activeSessions: 2,
  sessionsEndedAt: '2026-11-01T10:00:00Z',
  spas: [{ id: 5, name: 'Lotus Spa', city: 'Pune', active: true, relation: 'OWNER' }],
  packages: [{ id: 9, kind: 'SPA', name: 'Gold', spaName: 'Lotus Spa', status: 'ACTIVE', remainingSessions: 3, totalSessions: 5,
    purchasedAt: '2026-10-01T10:00:00Z' }],
  payments: [{ id: 3, bookingId: 11, bookingReference: 'NV-11', status: 'CAPTURED', amountCents: 250000, refundedCents: 50000,
    currency: 'INR', method: 'upi', createdAt: '2026-10-02T10:00:00Z' }]
};

describe('user detail', () => {
  it('is for admins and support only', () => {
    expect(render(routed, ['ROLE_USER'], '/admin/users/42')).toContain('Admin access required');
    expect(render(routed, ['ROLE_SUPPORT'], '/admin/users/42')).toContain('Loading account');
  });

  it('shows the profile, roles, status and sign-in times', () => {
    const html = render(<ProfileCard account={account} isSelf={false} />);
    for (const text of ['Asha Rao', 'Account #42 · asha', 'asha@example.test', '(verified)', '+919876543210', '(not verified)',
      'Spa owner', 'Customer', 'Active', 'Joined', 'Last sign-in', 'Password and a second factor'])
      expect(html).toContain(text);
    expect(render(<ProfileCard account={{ ...account, lastLoginAt: undefined }} isSelf />)).toContain('Never');
    expect(render(<ProfileCard account={{ ...account, lastLoginAt: undefined }} isSelf />)).toContain('(you)');
  });

  it('shows sessions, spas, packages and payments', () => {
    const html = render(<ActivityCards activity={activity} />);
    for (const text of ['Signed in on 2 devices', 'Lotus Spa', 'Owner · Pune', 'Gold · Lotus Spa', '3 of 5 sessions left',
      'NV-11', '₹2,500.00', '₹500.00 refunded'])
      expect(html).toContain(text);
    const empty = render(<ActivityCards activity={{ activeSessions: 0, spas: [], packages: [], payments: [] }} />);
    for (const text of ['Signed in on 0 devices', 'None.', 'None bought.', 'No online payments.']) expect(empty).toContain(text);
  });

  it('offers every action with nothing changed until confirmed', () => {
    const html = render(<AccountActions account={account} selfId="1" />);
    for (const text of ['Suspend account', 'Sign out everywhere', 'Save roles', 'Save contact details', 'Set password'])
      expect(html).toContain(text);
    expect(html).toMatch(/<input type="checkbox" checked=""[^>]*\/>Spa owner/);
    // Nothing to save until a role is ticked or unticked.
    expect(html).toMatch(/disabled=""[^>]*>Save roles/);
    expect(render(<AccountActions account={{ ...account, active: false }} />)).toContain('Reactivate account');
  });

  it("won't let an admin suspend themself", () => {
    const html = render(<AccountActions account={{ ...account, id: 1, roles: ['ROLE_ADMIN'] }} selfId="1" />);
    expect(html).toMatch(/disabled=""[^>]*>Suspend account/);
    expect(html).toContain('can&#x27;t suspend your own account');
  });

  it('leaves erased accounts alone', () => {
    const html = render(<AccountActions account={{ ...account, erased: true }} />);
    expect(html).toContain('asked for their data to be erased');
    expect(html).not.toContain('Save roles');
  });

  it('explains each admin change in the history', () => {
    const html = render(<HistoryList entries={[
      { id: 2, at: '2026-11-02T10:00:00Z', action: 'ROLES_CHANGED', type: 'UPDATE', actorId: 1, actor: 'Admin A',
        before: '{"roles":["ROLE_USER"],"active":true}', after: '{"action":"ROLES_CHANGED","roles":["ROLE_SUPPORT","ROLE_USER"]}' },
      { id: 1, at: '2026-11-01T10:00:00Z', action: 'SUSPENDED', type: 'STATUS_CHANGE', actorId: 1, actor: 'Admin A', reason: 'fraud' }
    ]} />);
    for (const text of ['Roles changed — added Support', 'Suspended', 'by Admin A', '“fraud”']) expect(html).toContain(text);
    expect(render(<HistoryList entries={[]} />)).toContain('No admin changes yet');
  });

  it('renders the account from the cache with its sections', () => {
    const client = new QueryClient();
    client.setQueryData(['admin-user', 42], account);
    client.setQueryData(['admin-user-activity', 42], activity);
    client.setQueryData(['admin-user-history', 42], []);
    const html = render(routed, ['ROLE_ADMIN'], '/admin/users/42?q=asha', client);
    for (const text of ['← All users', 'href="/admin/users?q=asha"', 'Asha Rao', 'Manage', 'Lotus Spa', 'Admin history'])
      expect(html).toContain(text);
    const support = render(routed, ['ROLE_SUPPORT'], '/admin/users/42', client);
    expect(support).not.toContain('Manage');
    expect(support).not.toContain('Admin history');
  });

  it('rejects an address that is not an account number', () => {
    expect(render(routed, ['ROLE_ADMIN'], '/admin/users/abc')).toContain('isn&#x27;t an account number');
  });

  it('asks for a reason and blocks confirming without one when required', () => {
    const dialog = (props: Partial<React.ComponentProps<typeof ConfirmDialog>>) =>
      renderToStaticMarkup(<ConfirmDialog isOpen title="Suspend?" confirmLabel="Suspend account" danger askReason reasonRequired
        onConfirm={() => undefined} onClose={() => undefined} {...props} />);
    const open = dialog({});
    expect(open).toContain('Reason — kept in the admin log');
    expect(open).toMatch(/<textarea[^>]*required=""/);
    expect(open).toMatch(/type="submit" disabled=""[^>]*>Suspend account/);
    expect(open).toContain('bg-rose-600');
    expect(dialog({ reasonRequired: false })).toContain('Reason (optional)');
    expect(dialog({ busy: true })).toContain('Working…');
    expect(dialog({ error: 'This is the last active admin account.' })).toMatch(/role="alert"[^>]*>This is the last active admin/);
    expect(dialog({ isOpen: false })).not.toContain('Suspend account');
  });
});
