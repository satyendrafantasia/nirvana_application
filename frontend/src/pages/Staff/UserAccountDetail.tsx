import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { showToast } from '../../components/common/Toast';
import CustomerOverview from '../../components/admin/CustomerOverview';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin, isSupport } from '../../auth/roles';
import { StatusBadge } from './UserAccounts';
import {
  type Account,
  type AuditEntry,
  type UserActivity,
  ADMIN_ROLES,
  AUDIT_LABELS,
  ROLE_LABELS,
  displayName,
  formatDate,
  formatDateTime,
  money,
  roleChanges,
  roleLabel,
  words
} from './userAdmin';

const field = 'w-full min-w-0 rounded-xl border px-3 py-2';
const card = 'rounded-2xl border bg-white p-4 md:p-5';

type Pending = null | 'suspend' | 'reactivate' | 'sign-out' | 'roles' | 'password';

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** Who the person is: profile, roles, status and when they joined and last signed in. */
export function ProfileCard({ account, isSelf }: { account: Account; isSelf: boolean }) {
  return (
    <section className={card} aria-labelledby="profile-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 id="profile-heading" className="break-words text-2xl font-bold">
            {displayName(account)}
            {isSelf && <span className="ml-2 text-base font-normal text-slate-500">(you)</span>}
          </h1>
          <p className="text-sm text-slate-600">Account #{account.id}{account.username ? ` · ${account.username}` : ''}</p>
        </div>
        <StatusBadge account={account} />
      </div>
      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label="Email">
          {account.email ? <>{account.email} <span className="text-sm text-slate-500">({account.emailVerified ? 'verified' : 'not verified'})</span></> : '—'}
        </Fact>
        <Fact label="Mobile">
          {account.phone ? <>{account.phone} <span className="text-sm text-slate-500">({account.phoneVerified ? 'verified' : 'not verified'})</span></> : '—'}
        </Fact>
        <Fact label="Roles">
          <span className="flex flex-wrap gap-1">
            {account.roles.map((r) => (
              <span key={r} className="rounded-full bg-primary-50 px-2 py-0.5 text-xs text-primary-800">{roleLabel(r)}</span>
            ))}
          </span>
        </Fact>
        <Fact label="Joined">{formatDateTime(account.createdAt, '—')}</Fact>
        <Fact label="Last sign-in">{formatDateTime(account.lastLoginAt)}</Fact>
        <Fact label="Sign-in">{account.mfaRequired ? 'Password and a second factor' : 'Standard'}</Fact>
      </dl>
    </section>
  );
}

/** Devices, spas, packages and payments. */
export function ActivityCards({ activity }: { activity: UserActivity }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card} aria-labelledby="sessions-heading">
        <h2 id="sessions-heading" className="font-semibold">Sessions</h2>
        <p className="text-sm text-slate-700">
          Signed in on {activity.activeSessions} device{activity.activeSessions === 1 ? '' : 's'}.
          {activity.sessionsEndedAt && ` Sessions last ended ${formatDateTime(activity.sessionsEndedAt)}.`}
        </p>
      </section>
      <section className={card} aria-labelledby="spas-heading">
        <h2 id="spas-heading" className="font-semibold">Spas they run</h2>
        {activity.spas.length === 0 ? (
          <p className="text-sm text-slate-600">None.</p>
        ) : (
          <ul className="divide-y text-sm">
            {activity.spas.map((s) => (
              <li key={`${s.relation}-${s.id}`} className="flex flex-wrap justify-between gap-2 py-2">
                <Link className="min-w-0 break-words underline" to={`/spas/${s.id}`}>{s.name}</Link>
                <span className="text-slate-600">
                  {s.relation === 'OWNER' ? 'Owner' : 'Front desk'}{s.city ? ` · ${s.city}` : ''}{s.active ? '' : ' · inactive'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={card} aria-labelledby="packages-heading">
        <h2 id="packages-heading" className="font-semibold">Packages</h2>
        {activity.packages.length === 0 ? (
          <p className="text-sm text-slate-600">None bought.</p>
        ) : (
          <ul className="divide-y text-sm">
            {activity.packages.map((p) => (
              <li key={`${p.kind}-${p.id}`} className="py-2">
                <span className="block break-words font-medium">{p.kind === 'PLATFORM' ? words(p.name) : p.name || 'Membership'}{p.spaName ? ` · ${p.spaName}` : ''}</span>
                <span className="block text-slate-600">
                  {words(p.status)} · {p.remainingSessions ?? '?'} of {p.totalSessions ?? '?'} sessions left · bought {formatDate(p.purchasedAt)}
                  {p.expiresAt ? ` · expires ${formatDate(p.expiresAt)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={card} aria-labelledby="payments-heading">
        <h2 id="payments-heading" className="font-semibold">Payments</h2>
        {activity.payments.length === 0 ? (
          <p className="text-sm text-slate-600">No online payments.</p>
        ) : (
          <ul className="divide-y text-sm">
            {activity.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="min-w-0 break-words">
                  {p.bookingReference ? (
                    <Link className="underline" to={`/admin/bookings?q=${encodeURIComponent(p.bookingReference)}`}>{p.bookingReference}</Link>
                  ) : `Booking ${p.bookingId}`}
                  {' · '}{formatDate(p.createdAt)}{p.method ? ` · ${p.method}` : ''}
                </span>
                <span className="text-slate-700">
                  {money(p.amountCents, p.currency)} · {words(p.status)}
                  {p.refundedCents > 0 ? ` · ${money(p.refundedCents, p.currency)} refunded` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const parse = (json?: string): Record<string, unknown> | null => {
  if (!json) return null;
  try {
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
};

function describe(entry: AuditEntry) {
  const before = parse(entry.before);
  const after = parse(entry.after);
  if (Array.isArray(before?.roles) && Array.isArray(after?.roles)) {
    const { added, removed } = roleChanges(before.roles as string[], after.roles as string[]);
    return [added.length ? `added ${added.map(roleLabel).join(', ')}` : '', removed.length ? `removed ${removed.map(roleLabel).join(', ')}` : '']
      .filter(Boolean).join('; ');
  }
  return '';
}

/** Who changed this account, what they did and why. */
export function HistoryList({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) return <p className="text-sm text-slate-600">No admin changes yet.</p>;
  return (
    <ol className="divide-y text-sm">
      {entries.map((e) => {
        const detail = describe(e);
        return (
          <li key={e.id} className="py-2">
            <span className="block font-medium">{AUDIT_LABELS[e.action ?? ''] ?? words(e.action ?? e.type)}{detail ? ` — ${detail}` : ''}</span>
            <span className="block text-slate-600">
              {formatDateTime(e.at, '—')} · by {e.actor ?? (e.actorId ? `account ${e.actorId}` : 'system')}
              {e.reason ? ` · “${e.reason}”` : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** What an admin can do to the account. Every change asks first and is kept in the admin log. */
export function AccountActions({ account, selfId }: { account: Account; selfId?: string }) {
  const qc = useQueryClient();
  const path = `/api/admin/users/${account.id}`;
  const isSelf = selfId != null && String(account.id) === String(selfId);
  const [pending, setPending] = useState<Pending>(null);
  const [roles, setRoles] = useState<string[]>(account.roles);
  const [email, setEmail] = useState(account.email ?? '');
  const [phone, setPhone] = useState(account.phone ?? '');
  const [confirmedContact, setConfirmedContact] = useState(false);
  const [take, setTake] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState('');

  const assignable = useQuery({
    queryKey: ['admin-user-roles'],
    queryFn: async () => (await client.get<string[]>('/api/admin/users/roles')).data,
    staleTime: Infinity
  });

  const changed = (message: string) => (next: Account) => {
    qc.setQueryData(['admin-user', account.id], next);
    void qc.invalidateQueries({ queryKey: ['admin-users'] });
    void qc.invalidateQueries({ queryKey: ['admin-user-activity', account.id] });
    void qc.invalidateQueries({ queryKey: ['admin-user-history', account.id] });
    setPending(null);
    setDone(message);
    showToast(message, 'success');
  };

  const action = useMutation({
    mutationFn: async ({ kind, reason }: { kind: Exclude<Pending, null>; reason: string }) => {
      const why = reason || undefined;
      if (kind === 'suspend' || kind === 'reactivate')
        return (await client.put<Account>(`${path}/status`, { active: kind === 'reactivate', reason: why })).data;
      if (kind === 'sign-out') return (await client.post<Account>(`${path}/sign-out`, { reason: why })).data;
      if (kind === 'roles') return (await client.put<Account>(`${path}/roles`, { roles, reason: why })).data;
      return (await client.put<Account>(`${path}/password`, { newPassword: password, reason: why })).data;
    },
    onSuccess: (next, { kind }) => {
      if (kind === 'password') {
        setPassword('');
        setAgain('');
      }
      changed(
        {
          suspend: 'Account suspended and signed out everywhere.',
          reactivate: 'Account reactivated. They can sign in again.',
          'sign-out': 'Signed out on every device.',
          roles: 'Roles saved. They sign in again to use them.',
          password: 'New password set. Give it to them privately; they are signed out everywhere.'
        }[kind]
      )(next);
    }
  });

  const contact = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { takeFromOtherAccount: take };
      if (email.trim() !== (account.email ?? '')) body.email = email.trim();
      if (phone.trim() !== (account.phone ?? '')) body.phone = phone.trim();
      if (confirmedContact) {
        body.emailVerified = true;
        body.phoneVerified = true;
      }
      return (await client.patch<Account>(`${path}/contact`, body)).data;
    },
    onSuccess: (next) => {
      setTake(false);
      setConfirmedContact(false);
      changed('Contact details saved.')(next);
    },
    onError: (e) => showToast(errorMessage(e), 'error')
  });
  const contactConflict = contact.isError && /already uses/.test(errorMessage(contact.error));

  const open = (kind: Exclude<Pending, null>) => {
    action.reset();
    setDone('');
    setPending(kind);
  };
  const { added, removed } = roleChanges(account.roles, roles);
  const losesOwnAdmin = isSelf && removed.some((r) => ADMIN_ROLES.includes(r)) && !roles.some((r) => ADMIN_ROLES.includes(r));
  const toggle = (role: string) => setRoles((r) => (r.includes(role) ? r.filter((x) => x !== role) : [...r, role].sort()));
  const passwordProblem =
    password && password.length < 12 ? 'Use at least 12 characters.' : again && again !== password ? "The two passwords don't match." : '';

  if (account.erased)
    return (
      <section className={card}>
        <h2 className="font-semibold">Manage</h2>
        <p className="text-slate-600">This person asked for their data to be erased. The account can't be changed.</p>
      </section>
    );

  return (
    <section className={`${card} space-y-6`} aria-labelledby="manage-heading">
      <h2 id="manage-heading" className="text-lg font-semibold">Manage</h2>

      <div className="space-y-2">
        <h3 className="font-medium">Access</h3>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {account.active ? (
            <Button variant="secondary" disabled={isSelf} onClick={() => open('suspend')}>Suspend account</Button>
          ) : (
            <Button onClick={() => open('reactivate')}>Reactivate account</Button>
          )}
          <Button variant="secondary" onClick={() => open('sign-out')}>Sign out everywhere</Button>
        </div>
        {isSelf && <p className="text-sm text-slate-600">You can't suspend your own account or remove your own admin access.</p>}
      </div>

      <div className="space-y-3">
        <h3 className="font-medium">Roles</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {(assignable.data ?? Object.keys(ROLE_LABELS)).map((role) => (
            <label key={role} className="flex items-center gap-2 rounded-xl border px-3 py-2">
              <input type="checkbox" checked={roles.includes(role)} onChange={() => toggle(role)} />
              {roleLabel(role)}
            </label>
          ))}
        </div>
        <p className="text-sm text-slate-600">Any role other than customer needs a password and second factor to sign in.</p>
        {losesOwnAdmin && <p role="alert" className="text-sm text-rose-700">You can't remove your own admin access.</p>}
        <Button disabled={(!added.length && !removed.length) || losesOwnAdmin} onClick={() => open('roles')}>Save roles</Button>
      </div>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); contact.mutate(); }}>
        <h3 className="font-medium">Contact details</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-sm">Email</span>
            <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm">Mobile number</span>
            <input className={field} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" />
          </label>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={confirmedContact} onChange={(e) => setConfirmedContact(e.target.checked)} className="mt-1" />
          <span>I've confirmed these belong to this person (marks them verified)</span>
        </label>
        {contactConflict && (
          <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm">
            <input type="checkbox" checked={take} onChange={(e) => setTake(e.target.checked)} className="mt-1" />
            <span>Remove it from the other account and give it to this one</span>
          </label>
        )}
        <Button type="submit" variant="secondary" disabled={contact.isPending}>Save contact details</Button>
        {contact.isError && <p role="alert" className="text-sm text-rose-700">{errorMessage(contact.error)}</p>}
      </form>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!passwordProblem && password) open('password'); }}>
        <h3 className="font-medium">Set a new password</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={field} type="password" autoComplete="new-password" aria-label="New password"
            placeholder="New password (12+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
          <input className={field} type="password" autoComplete="new-password" aria-label="Type it again"
            placeholder="Type it again" value={again} onChange={(e) => setAgain(e.target.value)} />
        </div>
        {passwordProblem && <p className="text-sm text-rose-700">{passwordProblem}</p>}
        <Button type="submit" variant="secondary" disabled={!password || password !== again || !!passwordProblem}>Set password</Button>
      </form>

      {done && <p role="status" className="text-sm text-emerald-700">{done}</p>}

      <ConfirmDialog
        isOpen={pending === 'suspend'}
        title={`Suspend ${displayName(account)}?`}
        description="They are signed out on every device at once and can't sign in until an admin reactivates the account."
        confirmLabel="Suspend account"
        danger
        askReason
        reasonRequired
        busy={action.isPending}
        error={action.isError ? errorMessage(action.error) : undefined}
        onConfirm={(reason) => action.mutate({ kind: 'suspend', reason })}
        onClose={() => setPending(null)}
      />
      <ConfirmDialog
        isOpen={pending === 'reactivate'}
        title={`Reactivate ${displayName(account)}?`}
        description="They can sign in again with their existing details."
        confirmLabel="Reactivate account"
        askReason
        busy={action.isPending}
        error={action.isError ? errorMessage(action.error) : undefined}
        onConfirm={(reason) => action.mutate({ kind: 'reactivate', reason })}
        onClose={() => setPending(null)}
      />
      <ConfirmDialog
        isOpen={pending === 'sign-out'}
        title="Sign out everywhere?"
        description="Every device they're signed in on is signed out now. They can sign in again straight away."
        confirmLabel="Sign out everywhere"
        askReason
        busy={action.isPending}
        error={action.isError ? errorMessage(action.error) : undefined}
        onConfirm={(reason) => action.mutate({ kind: 'sign-out', reason })}
        onClose={() => setPending(null)}
      />
      <ConfirmDialog
        isOpen={pending === 'roles'}
        title="Change roles?"
        description="They're signed out everywhere and sign in again to use the new roles."
        confirmLabel="Save roles"
        danger={removed.some((r) => ADMIN_ROLES.includes(r))}
        askReason
        busy={action.isPending}
        error={action.isError ? errorMessage(action.error) : undefined}
        onConfirm={(reason) => action.mutate({ kind: 'roles', reason })}
        onClose={() => setPending(null)}
      >
        <ul className="text-sm">
          {added.map((r) => <li key={r}>Add: {roleLabel(r)}</li>)}
          {removed.map((r) => <li key={r}>Remove: {roleLabel(r)}</li>)}
        </ul>
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={pending === 'password'}
        title="Set this password?"
        description="Their old password stops working and they're signed out everywhere. Give them the new one privately."
        confirmLabel="Set password"
        askReason
        busy={action.isPending}
        error={action.isError ? errorMessage(action.error) : undefined}
        onConfirm={(reason) => action.mutate({ kind: 'password', reason })}
        onClose={() => setPending(null)}
      />
    </section>
  );
}

export default function UserAccountDetail() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const allowed = isSupport(user?.roles);
  const admin = isAdmin(user?.roles);
  const userId = Number(id);
  const valid = Number.isInteger(userId) && userId > 0;

  const account = useQuery({
    queryKey: ['admin-user', userId],
    queryFn: async () => (await client.get<Account>(`/api/admin/users/${userId}`)).data,
    enabled: allowed && valid
  });
  const activity = useQuery({
    queryKey: ['admin-user-activity', userId],
    queryFn: async () => (await client.get<UserActivity>(`/api/admin/users/${userId}/activity`)).data,
    enabled: allowed && valid && account.isSuccess
  });
  const history = useQuery({
    queryKey: ['admin-user-history', userId],
    queryFn: async () => (await client.get<AuditEntry[]>(`/api/admin/users/${userId}/history`)).data,
    enabled: admin && valid && account.isSuccess
  });

  if (!allowed)
    return (
      <div className="mx-auto max-w-xl space-y-3 p-8">
        <h1 className="text-2xl font-bold">Admin access required</h1>
        <Link to="/">Go home</Link>
      </div>
    );

  const back = (
    <Link to={{ pathname: '/admin/users', search: location.search }} className="inline-block text-sm text-primary-700 underline">
      ← All users
    </Link>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 md:p-8">
      {back}
      {!valid && <p role="alert" className="text-rose-700">That isn't an account number.</p>}
      {account.isPending && valid && (
        <div role="status" className="space-y-3">
          <div className="h-32 animate-pulse rounded-2xl bg-slate-100" />
          <span className="sr-only">Loading account…</span>
        </div>
      )}
      {account.isError && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800 sm:flex-row sm:items-center sm:justify-between">
          <span>{errorMessage(account.error)}</span>
          <Button variant="secondary" size="sm" onClick={() => void account.refetch()}>Try again</Button>
        </div>
      )}
      {account.data && (
        <>
          <ProfileCard account={account.data} isSelf={String(account.data.id) === String(user?.id)} />
          {activity.isPending && <p role="status" className="text-sm">Loading activity…</p>}
          {activity.isError && <p role="alert" className="text-sm text-rose-700">{errorMessage(activity.error)}</p>}
          {activity.data && <ActivityCards activity={activity.data} />}
          {admin && <AccountActions key={`${account.data.id}-${account.data.roles.join()}-${account.data.active}`} account={account.data} selfId={user?.id} />}
          <section className={card}>
            <CustomerOverview userId={account.data.id} />
          </section>
          {admin && (
            <section className={card} aria-labelledby="history-heading">
              <h2 id="history-heading" className="mb-2 font-semibold">Admin history</h2>
              {history.isPending && <p role="status" className="text-sm">Loading history…</p>}
              {history.isError && <p role="alert" className="text-sm text-rose-700">{errorMessage(history.error)}</p>}
              {history.data && <HistoryList entries={history.data} />}
            </section>
          )}
        </>
      )}
    </div>
  );
}
