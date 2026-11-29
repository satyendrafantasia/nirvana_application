import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import UserAccounts, { AccountPanel, type Account } from './UserAccounts';
import { isAppRoute } from '../../seo/routes';

function render(node: React.ReactNode, roles = ['ROLE_ADMIN']) {
  const auth = {
    user: { id: '1', firstName: 'A', lastName: 'D', email: 'a@example.test', roles },
    token: 't',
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
        <StaticRouter location="/admin/users">{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

const account: Account = {
  id: 42,
  username: 'asha',
  name: 'Asha Rao',
  email: 'asha@example.test',
  emailVerified: true,
  phone: '+919876543210',
  phoneVerified: false,
  roles: ['ROLE_SPA_OWNER', 'ROLE_USER'],
  active: true,
  mfaRequired: true,
  erased: false
};

describe('user accounts', () => {
  it('is for admins only and reloads at its own address', () => {
    expect(render(<UserAccounts />, ['ROLE_SPA_OWNER'])).toContain('Admin access required');
    expect(render(<UserAccounts />)).toContain('Find an account by name, email, username or mobile number');
    expect(isAppRoute('/admin/users')).toBe(true);
  });
  it('shows the account with every correction an admin can make', () => {
    const html = render(<AccountPanel account={account} selfId="1" />);
    for (const text of ['Asha Rao', 'asha@example.test', '+919876543210', '(not verified)', 'signs in with a second factor',
      'Save contact details', 'Save roles', 'Set password', 'Sign out everywhere', 'Turn account off'])
      expect(html).toContain(text);
    expect(html).toMatch(/<input type="checkbox" checked=""[^>]*\/>Spa owner/);
  });
  it("won't let an admin turn their own account off", () => {
    expect(render(<AccountPanel account={{ ...account, id: 1 }} selfId="1" />)).toMatch(/disabled=""[^>]*>Turn account off/);
  });
  it('leaves erased accounts alone', () => {
    const html = render(<AccountPanel account={{ ...account, erased: true }} />);
    expect(html).toContain('asked for their data to be erased');
    expect(html).not.toContain('Save roles');
  });
});
