import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin, isSupport } from '../../auth/roles';
import CustomerOverview from '../../components/admin/CustomerOverview';

export type Account = {
  id: number;
  username?: string;
  name?: string;
  email?: string;
  emailVerified?: boolean;
  phone?: string;
  phoneVerified?: boolean;
  roles: string[];
  active: boolean;
  mfaRequired: boolean;
  lastLoginAt?: string;
  createdAt?: string;
  erased: boolean;
};
type UserPage = { items: Account[]; total: number; page: number; pages: number };

export const ROLE_LABELS: Record<string, string> = {
  ROLE_USER: 'Customer',
  ROLE_SPA_OWNER: 'Spa owner',
  ROLE_SPA_MANAGER: 'Spa manager',
  ROLE_SPA_STAFF: 'Front-desk staff',
  ROLE_ADMIN: 'Admin',
  ROLE_PLATFORM_ADMIN: 'Platform admin'
};
const label = (role: string) => ROLE_LABELS[role] ?? role.replace(/^ROLE_/, '').toLowerCase();
const when = (value?: string) => (value ? new Date(value).toLocaleString() : 'never');
const field = 'w-full rounded-xl border px-3 py-2';

function Alert({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="text-rose-700">
      {errorMessage(error)}
    </p>
  ) : null;
}

/** One account: contact details, roles, on/off, a new password and ending sessions. */
export function AccountPanel({ account, selfId, canEdit = true }: { account: Account; selfId?: string; canEdit?: boolean }) {
  const qc = useQueryClient();
  const path = `/api/admin/users/${account.id}`;
  const isSelf = selfId != null && String(account.id) === String(selfId);
  const [reason, setReason] = useState('');
  const [email, setEmail] = useState(account.email ?? '');
  const [phone, setPhone] = useState(account.phone ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [take, setTake] = useState(false);
  const [roles, setRoles] = useState<string[]>(account.roles);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState('');

  const assignable = useQuery({
    queryKey: ['admin-user-roles'],
    queryFn: async () => (await client.get<string[]>('/api/admin/users/roles')).data,
    staleTime: Infinity
  });
  const saved = (message: string) => (next: { data: Account }) => {
    setDone(message);
    qc.setQueryData(['admin-user', account.id], next.data);
    void qc.invalidateQueries({ queryKey: ['admin-users'] });
  };
  const why = () => reason.trim() || undefined;

  const contact = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { reason: why(), takeFromOtherAccount: take };
      if (email.trim() !== (account.email ?? '')) body.email = email.trim();
      if (phone.trim() !== (account.phone ?? '')) body.phone = phone.trim();
      if (confirmed) {
        body.emailVerified = true;
        body.phoneVerified = true;
      }
      return client.patch<Account>(`${path}/contact`, body);
    },
    onSuccess: (r) => {
      saved('Contact details saved.')(r);
      setTake(false);
      setConfirmed(false);
    }
  });
  const conflict = contact.isError && /already uses/.test(errorMessage(contact.error));
  const saveRoles = useMutation({
    mutationFn: () => client.put<Account>(`${path}/roles`, { roles, reason: why() }),
    onSuccess: saved('Roles saved. The person signs in again to use them.')
  });
  const status = useMutation({
    mutationFn: (active: boolean) => client.put<Account>(`${path}/status`, { active, reason: why() }),
    onSuccess: (r) => saved(r.data.active ? 'Account turned on.' : 'Account turned off and signed out.')(r)
  });
  const newPassword = useMutation({
    mutationFn: () => client.put<Account>(`${path}/password`, { newPassword: password, reason: why() }),
    onSuccess: (r) => {
      setPassword('');
      setAgain('');
      saved('New password set. Give it to the person privately; they are signed out everywhere.')(r);
    }
  });
  const signOut = useMutation({
    mutationFn: () => client.post<Account>(`${path}/sign-out`, { reason: why() }),
    onSuccess: saved('Signed out on every device.')
  });

  if (account.erased)
    return (
      <section className="card space-y-2 p-5">
        <h2 className="text-lg font-semibold">Account {account.id}</h2>
        <p className="text-slate-600">This person asked for their data to be erased. The account can't be changed.</p>
      </section>
    );

  const toggle = (role: string) =>
    setRoles((r) => (r.includes(role) ? r.filter((x) => x !== role) : [...r, role].sort()));
  const passwordProblem =
    password && password.length < 12
      ? 'Use at least 12 characters.'
      : again && again !== password
        ? "The two passwords don't match."
        : '';

  return (
    <section className="card space-y-6 p-5" aria-labelledby={`account-${account.id}`}>
      <header className="space-y-1">
        <h2 id={`account-${account.id}`} className="text-xl font-semibold">
          {account.name || account.username || `Account ${account.id}`}
          {isSelf && <span className="ml-2 text-sm font-normal text-slate-500">(you)</span>}
        </h2>
        <p className="text-sm text-slate-600">
          Account {account.id} · username {account.username || '—'} · last sign-in {when(account.lastLoginAt)}
          {account.mfaRequired && ' · signs in with a second factor'}
        </p>
        <p className={account.active ? 'text-emerald-700' : 'text-rose-700'}>{account.active ? 'Active' : 'Turned off'}</p>
        {!canEdit && <p className="break-words text-sm">{[account.email, account.phone].filter(Boolean).join(' · ') || 'No contact details'} · {account.roles.map(label).join(', ')}</p>}
      </header>

      <CustomerOverview userId={account.id} />
      {canEdit && <>

      <label className="block space-y-1">
        <span className="font-medium">Reason (kept in the admin log)</span>
        <input className={field} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Customer called support from their new number" />
      </label>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); contact.mutate(); }}>
        <h3 className="font-semibold">Contact details</h3>
        <label className="block space-y-1">
          <span>Email {account.email && (account.emailVerified ? '(verified)' : '(not verified)')}</span>
          <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block space-y-1">
          <span>Mobile number {account.phone && (account.phoneVerified ? '(verified)' : '(not verified)')}</span>
          <input className={field} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" />
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
          <span>I've confirmed these belong to this person (marks them verified)</span>
        </label>
        {conflict && (
          <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3">
            <input type="checkbox" checked={take} onChange={(e) => setTake(e.target.checked)} className="mt-1" />
            <span>Remove it from the other account and give it to this one</span>
          </label>
        )}
        <Button type="submit" disabled={contact.isPending}>Save contact details</Button>
        <Alert error={contact.error} />
      </form>

      <div className="space-y-3">
        <h3 className="font-semibold">Roles</h3>
        <div className="flex flex-wrap gap-3">
          {(assignable.data ?? Object.keys(ROLE_LABELS)).map((role) => (
            <label key={role} className="flex items-center gap-2 rounded-xl border px-3 py-2">
              <input type="checkbox" checked={roles.includes(role)} onChange={() => toggle(role)} />
              {label(role)}
            </label>
          ))}
        </div>
        <p className="text-sm text-slate-600">Any role other than customer needs a password and second factor to sign in.</p>
        <Button disabled={saveRoles.isPending} onClick={() => saveRoles.mutate()}>Save roles</Button>
        <Alert error={saveRoles.error} />
      </div>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!passwordProblem) newPassword.mutate(); }}>
        <h3 className="font-semibold">Set a new password</h3>
        <input className={field} type="password" autoComplete="new-password" aria-label="New password"
          placeholder="New password (12+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <input className={field} type="password" autoComplete="new-password" aria-label="Type it again"
          placeholder="Type it again" value={again} onChange={(e) => setAgain(e.target.value)} />
        {passwordProblem && <p className="text-rose-700">{passwordProblem}</p>}
        <Button type="submit" disabled={newPassword.isPending || !password || password !== again || !!passwordProblem}>
          Set password
        </Button>
        <Alert error={newPassword.error} />
      </form>

      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button variant="secondary" disabled={signOut.isPending} onClick={() => signOut.mutate()}>Sign out everywhere</Button>
        {account.active ? (
          <Button variant="secondary" disabled={status.isPending || isSelf}
            onClick={() => window.confirm('Turn this account off? They are signed out and cannot sign in.') && status.mutate(false)}>
            Turn account off
          </Button>
        ) : (
          <Button disabled={status.isPending} onClick={() => status.mutate(true)}>Turn account on</Button>
        )}
      </div>
      <Alert error={status.error ?? signOut.error} />
      {done && <p role="status" className="text-emerald-700">{done}</p>}
      </>}
    </section>
  );
}

export default function UserAccounts() {
  const { user } = useAuth();
  const allowed = isSupport(user?.roles);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);

  const found = useQuery({
    queryKey: ['admin-users', q, role, page],
    queryFn: async () =>
      (await client.get<UserPage>('/api/admin/users', { params: { q: q || undefined, role: role || undefined, page } })).data,
    enabled: allowed
  });
  const account = useQuery({
    queryKey: ['admin-user', selected],
    queryFn: async () => (await client.get<Account>(`/api/admin/users/${selected}`)).data,
    enabled: allowed && selected != null
  });

  if (!allowed)
    return (
      <div className="mx-auto max-w-xl space-y-3 p-8">
        <h1 className="text-2xl font-bold">Admin access required</h1>
        <Link to="/">Go home</Link>
      </div>
    );
  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">User accounts</h1>
        <p className="text-slate-600">Find an account by name, email, username or mobile number, then correct it.</p>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setPage(0); setQ(typed.trim()); }}>
        <input className="min-w-0 flex-1 rounded-xl border px-3 py-2" aria-label="Search accounts" value={typed}
          onChange={(e) => setTyped(e.target.value)} placeholder="Name, email or mobile" />
        <select className="rounded-xl border px-3 py-2" aria-label="Role" value={role}
          onChange={(e) => { setPage(0); setRole(e.target.value); }}>
          <option value="">Any role</option>
          {Object.entries(ROLE_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
        <Button type="submit">Search</Button>
      </form>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-2">
          {found.isPending && <p role="status">Loading accounts…</p>}
          <Alert error={found.error} />
          {found.data && <p className="text-sm text-slate-600">{found.data.total} account{found.data.total === 1 ? '' : 's'}</p>}
          <ul className="space-y-2">
            {found.data?.items.map((a) => (
              <li key={a.id}>
                <button type="button" aria-pressed={selected === a.id} onClick={() => setSelected(a.id)}
                  className={`w-full rounded-xl border p-3 text-left ${selected === a.id ? 'border-primary-700 bg-primary-50' : 'bg-white'}`}>
                  <span className="block font-medium">
                    {a.name || a.username || `Account ${a.id}`}
                    {!a.active && <span className="ml-2 text-sm text-rose-700">off</span>}
                  </span>
                  <span className="block break-words text-sm text-slate-600">
                    {[a.email, a.phone].filter(Boolean).join(' · ') || 'no contact details'}
                  </span>
                  <span className="block text-xs text-slate-500">{a.roles.map(label).join(', ')}</span>
                </button>
              </li>
            ))}
          </ul>
          {found.data && found.data.pages > 1 && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span className="text-sm">Page {page + 1} of {found.data.pages}</span>
              <Button variant="secondary" disabled={page + 1 >= found.data.pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          )}
        </div>
        <div>
          {selected == null && <p className="card p-6 text-slate-600">Choose an account to see and change it.</p>}
          {account.isPending && selected != null && <p role="status">Loading account…</p>}
          <Alert error={account.error} />
          {account.data && <AccountPanel key={account.data.id} account={account.data} selfId={user?.id} canEdit={isAdmin(user?.roles)} />}
        </div>
      </div>
    </div>
  );
}
