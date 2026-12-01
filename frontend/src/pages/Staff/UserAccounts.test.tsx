import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient } from '@tanstack/react-query';
import UserAccounts, { StatusBadge, UserResults } from './UserAccounts';
import { account, render } from './userAdminTestUtils';
import { isAppRoute } from '../../seo/routes';
import { roleChanges, statusOf } from './userAdmin';

describe('users list', () => {
  it('is for admins and support only and reloads at its own address', () => {
    expect(render(<UserAccounts />, ['ROLE_SPA_OWNER'])).toContain('Admin access required');
    expect(render(<UserAccounts />, ['ROLE_USER'])).toContain('Admin access required');
    expect(render(<UserAccounts />, ['ROLE_SUPPORT'])).toContain('>Users</h1>');
    expect(isAppRoute('/admin/users')).toBe(true);
    expect(isAppRoute('/admin/users/42')).toBe(true);
    expect(isAppRoute('/admin/users/abc')).toBe(false);
  });

  it('has the search box, every filter and a loading state', () => {
    const html = render(<UserAccounts />);
    for (const text of ['type="search"', 'Any role', 'Any status', 'Suspended', 'Joined from', 'Joined to', 'Newest sign-ups',
      'Recently signed in', 'Loading accounts'])
      expect(html).toContain(text);
    expect(html).not.toContain('Clear filters');
  });

  it('keeps the filters in the address so the back link restores them', () => {
    const html = render(<UserAccounts />, ['ROLE_ADMIN'], '/admin/users?q=asha&status=suspended&from=2026-01-01&sort=name:asc');
    expect(html).toContain('value="asha"');
    expect(html).toMatch(/<option value="suspended" selected="">/);
    expect(html).toContain('value="2026-01-01"');
    expect(html).toMatch(/<option value="name:asc" selected="">/);
    expect(html).toContain('Clear filters');
  });

  it('warns about a backwards date range instead of asking the server', () => {
    const html = render(<UserAccounts />, ['ROLE_ADMIN'], '/admin/users?from=2026-06-02&to=2026-06-01');
    expect(html).toContain('must be on or before');
    expect(html).not.toContain('Loading accounts');
  });

  it('shows an empty state and a count from the server', () => {
    const client = new QueryClient();
    client.setQueryData(['admin-users', { q: 'zz', role: '', status: '', joinedFrom: '', joinedTo: '', sort: 'createdAt:desc', page: 0 }],
      { items: [], total: 0, page: 0, pages: 0 });
    expect(render(<UserAccounts />, ['ROLE_ADMIN'], '/admin/users?q=zz', client)).toContain('No accounts match');

    const full = new QueryClient();
    full.setQueryData(['admin-users', { q: '', role: '', status: '', joinedFrom: '', joinedTo: '', sort: 'createdAt:desc', page: 1 }],
      { items: [account], total: 26, page: 1, pages: 2 });
    const html = render(<UserAccounts />, ['ROLE_ADMIN'], '/admin/users?page=1', full);
    expect(html).toContain('Showing 26–26 of 26 accounts');
    expect(html).toContain('Page 2 of 2');
  });

  it('lists each account as a card on phones and a table row on wide screens', () => {
    const html = render(<UserResults items={[account, { ...account, id: 7, name: '', username: 'off', active: false }]} query="?q=a" />);
    expect(html).toContain('md:hidden');
    expect(html).toContain('hidden overflow-hidden rounded-xl border bg-white md:block');
    expect(html.match(/href="\/admin\/users\/42\?q=a"/g)).toHaveLength(2);
    for (const text of ['Asha Rao', 'asha@example.test · +919876543210', 'Spa owner, Customer', 'Active', 'Suspended', '>off<'])
      expect(html).toContain(text);
    // Long emails wrap instead of pushing the page sideways at 375px.
    expect(html).toContain('break-all');
  });

  it('labels each status', () => {
    expect(statusOf({ active: true, erased: false })).toBe('active');
    expect(statusOf({ active: false, erased: false })).toBe('suspended');
    expect(statusOf({ active: false, erased: true })).toBe('erased');
    expect(renderToStaticMarkup(<StatusBadge account={{ active: false, erased: true }} />)).toContain('Erased');
  });

  it('works out which roles a change adds and removes', () => {
    expect(roleChanges(['ROLE_USER', 'ROLE_ADMIN'], ['ROLE_USER', 'ROLE_SUPPORT'])).toEqual({
      added: ['ROLE_SUPPORT'],
      removed: ['ROLE_ADMIN']
    });
  });
});
