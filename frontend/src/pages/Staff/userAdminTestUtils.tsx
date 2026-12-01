import React from 'react';
import { vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../contexts/AuthContext';
import type { Account } from './userAdmin';

/** Test helpers for the admin users pages: render as a signed-in staff member at an address. */
export function render(node: React.ReactNode, roles = ['ROLE_ADMIN'], location = '/admin/users', client = new QueryClient()) {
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
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <StaticRouter location={location}>{node}</StaticRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

export const account: Account = {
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
  createdAt: '2026-03-01T10:00:00Z',
  lastLoginAt: '2026-11-30T10:00:00Z',
  erased: false
};
