import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { useDebounced } from '../../hooks/useDebounced';
import { isSupport } from '../../auth/roles';
import {
  type Account,
  type UserPage,
  ROLE_LABELS,
  SORTS,
  STATUS_LABELS,
  STATUS_STYLES,
  displayName,
  formatDate,
  formatDateTime,
  roleLabel,
  statusOf
} from './userAdmin';

export { ROLE_LABELS, type Account } from './userAdmin';

const PAGE_SIZE = 25;
const field = 'w-full min-w-0 rounded-xl border bg-white px-3 py-2';

export function StatusBadge({ account }: { account: Pick<Account, 'active' | 'erased'> }) {
  const status = statusOf(account);
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

const contact = (a: Account) => [a.email, a.phone].filter(Boolean).join(' · ') || 'No contact details';
const roles = (a: Account) => a.roles.map(roleLabel).join(', ') || '—';

/** The accounts, as a table on wide screens and as cards on phones. */
export function UserResults({ items, query }: { items: Account[]; query: string }) {
  const to = (id: number) => ({ pathname: `/admin/users/${id}`, search: query });
  return (
    <>
      <ul className="space-y-2 md:hidden" aria-label="Accounts">
        {items.map((a) => (
          <li key={a.id}>
            <Link to={to(a.id)} className="block rounded-xl border bg-white p-4 hover:border-primary-300">
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0 break-words font-medium">{displayName(a)}</span>
                <StatusBadge account={a} />
              </span>
              <span className="mt-1 block break-all text-sm text-slate-600">{contact(a)}</span>
              <span className="mt-1 block text-xs text-slate-500">{roles(a)}</span>
              <span className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-500">
                <span>Joined {formatDate(a.createdAt)}</span>
                <span>Last sign-in {formatDate(a.lastLoginAt)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden rounded-xl border bg-white md:block">
        <table className="w-full table-fixed text-left text-sm">
          <caption className="sr-only">Accounts</caption>
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="w-[22%] px-4 py-3">Name</th>
              <th scope="col" className="w-[27%] px-4 py-3">Contact</th>
              <th scope="col" className="w-[16%] px-4 py-3">Roles</th>
              <th scope="col" className="w-[12%] px-3 py-3">Status</th>
              <th scope="col" className="w-[11%] px-3 py-3">Joined</th>
              <th scope="col" className="w-[12%] px-3 py-3">Last sign-in</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {items.map((a) => (
              <tr key={a.id} className="hover:bg-primary-50/40">
                <td className="px-4 py-3">
                  <Link to={to(a.id)} className="font-medium text-primary-700 underline-offset-2 hover:underline">
                    {displayName(a)}
                  </Link>
                  <span className="block truncate text-xs text-slate-500">#{a.id}{a.username ? ` · ${a.username}` : ''}</span>
                </td>
                <td className="break-words px-4 py-3 text-slate-700">{contact(a)}</td>
                <td className="px-4 py-3 text-slate-700">{roles(a)}</td>
                <td className="px-3 py-3"><StatusBadge account={a} /></td>
                <td className="px-3 py-3 text-slate-600">{formatDate(a.createdAt)}</td>
                <td className="px-3 py-3 text-slate-600" title={formatDateTime(a.lastLoginAt)}>{formatDate(a.lastLoginAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function LoadingRows() {
  return (
    <div role="status" aria-label="Loading accounts" className="space-y-2">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
      ))}
      <span className="sr-only">Loading accounts…</span>
    </div>
  );
}

export default function UserAccounts() {
  const { user } = useAuth();
  const allowed = isSupport(user?.roles);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const role = params.get('role') ?? '';
  const status = params.get('status') ?? '';
  const joinedFrom = params.get('from') ?? '';
  const joinedTo = params.get('to') ?? '';
  const sort = params.get('sort') ?? SORTS[0].value;
  const page = Math.max(0, Number(params.get('page')) || 0);
  const [typed, setTyped] = useState(q);
  const debounced = useDebounced(typed.trim(), 350);

  /** Changes one or more filters and goes back to the first page. */
  const update = (changes: Record<string, string>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        if (!('page' in changes)) next.delete('page');
        return next;
      },
      { replace: true }
    );

  useEffect(() => {
    if (debounced !== q) update({ q: debounced });
    // Only the settled search text drives this; `q` follows from it.
  }, [debounced]);

  const [sortField, sortDir] = sort.split(':');
  const badRange = !!joinedFrom && !!joinedTo && joinedFrom > joinedTo;
  const found = useQuery({
    queryKey: ['admin-users', { q, role, status, joinedFrom, joinedTo, sort, page }],
    queryFn: async () =>
      (
        await client.get<UserPage>('/api/admin/users', {
          params: {
            q: q || undefined,
            role: role || undefined,
            status: status || undefined,
            joinedFrom: joinedFrom || undefined,
            joinedTo: joinedTo || undefined,
            sort: sortField,
            dir: sortDir,
            page,
            size: PAGE_SIZE
          }
        })
      ).data,
    enabled: allowed && !badRange,
    placeholderData: keepPreviousData
  });

  if (!allowed)
    return (
      <div className="mx-auto max-w-xl space-y-3 p-8">
        <h1 className="text-2xl font-bold">Admin access required</h1>
        <Link to="/">Go home</Link>
      </div>
    );

  const filtered = !!(q || role || status || joinedFrom || joinedTo);
  const data = found.data;
  const first = data && data.total > 0 ? data.page * PAGE_SIZE + 1 : 0;
  const last = data ? Math.min(data.total, (data.page + 1) * PAGE_SIZE) : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 md:p-8">
      <div>
        <h1 className="text-2xl font-bold md:text-3xl">Users</h1>
        <p className="text-slate-600">Find anyone with a Nirvana account, see what they hold and manage their access.</p>
      </div>

      <section aria-label="Search and filters" className="space-y-3 rounded-2xl border bg-white p-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Search</span>
          <input
            className={field}
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Name, email, mobile, username or account number"
            aria-describedby="search-hint"
          />
          <span id="search-hint" className="sr-only">Results update as you type.</span>
        </label>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <label className="block space-y-1">
            <span className="text-sm font-medium">Role</span>
            <select className={field} value={role} onChange={(e) => update({ role: e.target.value })}>
              <option value="">Any role</option>
              {Object.entries(ROLE_LABELS).map(([value, text]) => (
                <option key={value} value={value}>{text}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium">Status</span>
            <select className={field} value={status} onChange={(e) => update({ status: e.target.value })}>
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="erased">Erased</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium">Joined from</span>
            <input className={field} type="date" value={joinedFrom} max={joinedTo || undefined}
              onChange={(e) => update({ from: e.target.value })} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium">Joined to</span>
            <input className={field} type="date" value={joinedTo} min={joinedFrom || undefined}
              onChange={(e) => update({ to: e.target.value })} />
          </label>
          <label className="col-span-2 block space-y-1 lg:col-span-1">
            <span className="text-sm font-medium">Sort by</span>
            <select className={field} value={sort} onChange={(e) => update({ sort: e.target.value })}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </label>
        </div>
        {badRange && <p role="alert" className="text-sm text-rose-700">The “from” date must be on or before the “to” date.</p>}
        {filtered && (
          <Button variant="ghost" size="sm" onClick={() => { setTyped(''); setParams(new URLSearchParams(), { replace: true }); }}>
            Clear filters
          </Button>
        )}
      </section>

      <section aria-label="Results" aria-busy={found.isFetching} className="space-y-3">
        {found.isPending && !badRange && <LoadingRows />}
        {found.isError && (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800 sm:flex-row sm:items-center sm:justify-between">
            <span>Couldn't load accounts. {errorMessage(found.error)}</span>
            <Button variant="secondary" size="sm" onClick={() => void found.refetch()}>Try again</Button>
          </div>
        )}
        {data && data.total === 0 && (
          <div className="rounded-xl border border-dashed bg-white p-8 text-center">
            <p className="font-medium">No accounts match</p>
            <p className="text-sm text-slate-600">{filtered ? 'Try fewer filters or a shorter search.' : 'Nobody has signed up yet.'}</p>
          </div>
        )}
        {data && data.total > 0 && (
          <>
            <p className="text-sm text-slate-600" aria-live="polite">
              Showing {first}–{last} of {data.total} account{data.total === 1 ? '' : 's'}
              {found.isFetching && !found.isPending ? ' · updating…' : ''}
            </p>
            <UserResults items={data.items} query={params.toString() ? `?${params.toString()}` : ''} />
            {data.pages > 1 && (
              <nav aria-label="Pages" className="flex items-center justify-between gap-2">
                <Button variant="secondary" disabled={page === 0} onClick={() => update({ page: String(page - 1) })}>Previous</Button>
                <span className="text-sm">Page {data.page + 1} of {data.pages}</span>
                <Button variant="secondary" disabled={page + 1 >= data.pages} onClick={() => update({ page: String(page + 1) })}>Next</Button>
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}
