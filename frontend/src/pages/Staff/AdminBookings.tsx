import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { getSlots } from '../../api/bookingApi';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isFinance, isOps } from '../../auth/roles';
import SpaStatus from '../../components/admin/SpaStatus';

export type AdminBooking = {
  id: number;
  reference: string;
  status: string;
  startTs: string;
  endTs?: string;
  paymentMode?: string;
  paymentStatus?: string;
  priceCents?: number;
  remainderCents?: number;
  paidOnlineCents?: number;
  refundedCents?: number;
  currency?: string;
  refundStatus?: string;
  guests?: number;
  spaId: number;
  spaName: string;
  spaCity?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  serviceId?: number;
  serviceName?: string;
  therapistName?: string;
  spaReply?: string;
  cancellationReason?: string;
  customerNotes?: string;
};
type Payment = { id: number; gateway: string; status: string; amountCents: number; refundedCents: number; currency: string; capturedAt?: string };
type Refund = { id: number; status: string; amountCents: number; currency: string; reason?: string; voucher?: boolean; voucherCode?: string; createdAt?: string };
type History = { action: string; entity: string; reason?: string; at?: string; actor?: string };
export type BookingDetail = AdminBooking & {
  payments: Payment[];
  refunds: Refund[];
  history: History[];
  refundableCents: number;
  actions: string[];
};
type BookingPage = { items: AdminBooking[]; total: number; page: number; pages: number };
type SpaRow = { id: number; name: string; city?: string; active?: boolean; bookings: number; upcoming: number; awaitingSpa: number; openRefunds: number };

export const STATUS_FILTERS: [string, string][] = [
  ['', 'Any status'],
  ['AWAITING_SPA', 'Waiting for the spa to accept'],
  ['CONFIRMED', 'Confirmed'],
  ['PENDING_PAYMENT', 'Awaiting payment'],
  ['ARRIVED', 'Checked in'],
  ['COMPLETED', 'Completed'],
  ['CANCELLED', 'Cancelled'],
  ['NO_SHOW', 'No-show'],
  ['REFUND_OPEN', 'Refund in progress']
];

export const money = (cents?: number, currency = 'INR') =>
  cents == null ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(cents / 100);
const when = (value?: string) => (value ? new Date(value).toLocaleString() : '—');
export const statusLabel = (s: string) => s.replaceAll('_', ' ').toLowerCase();
const field = 'rounded-xl border px-3 py-2';

function Alert({ error }: { error: unknown }) {
  return error ? <p role="alert" className="text-rose-700">{errorMessage(error)}</p> : null;
}

/** Changing the time: free times for the same treatment and party size on a chosen day. */
function MoveBooking({ booking, onDone }: { booking: BookingDetail; onDone: () => void }) {
  const [day, setDay] = useState(booking.startTs.slice(0, 10));
  const [slot, setSlot] = useState('');
  const [reason, setReason] = useState('');
  const slots = useQuery({
    queryKey: ['admin-move-slots', booking.id, day],
    enabled: !!day && booking.serviceId != null,
    queryFn: () => getSlots(String(booking.spaId), String(booking.serviceId), day, booking.guests ?? 1)
  });
  const free = (slots.data ?? []).filter((s) => s.available && Date.parse(s.startTime) !== Date.parse(booking.startTs));
  const move = useMutation({
    mutationFn: () =>
      client.post(`/api/owner/spas/${booking.spaId}/desk/bookings/${booking.id}/move`, { slotId: Number(slot), reason: reason.trim() || undefined }),
    onSuccess: onDone
  });
  return (
    <div className="space-y-2 rounded-xl border p-3">
      <label className="block space-y-1">
        <span className="text-sm">Day</span>
        <input type="date" className={field} value={day} onChange={(e) => { setDay(e.target.value); setSlot(''); }} />
      </label>
      {slots.isFetching && <p role="status">Finding free times…</p>}
      {slots.data && free.length === 0 && <p className="text-slate-600">No free times that day.</p>}
      <div className="flex flex-wrap gap-2">
        {free.map((s) => (
          <button key={s.id} type="button" aria-pressed={slot === s.id} onClick={() => setSlot(s.id)}
            className={`rounded-lg border px-3 py-1 ${slot === s.id ? 'bg-primary-700 text-white' : 'bg-white'}`}>
            {new Date(s.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </button>
        ))}
      </div>
      <input className={`${field} w-full`} aria-label="Reason for the change" placeholder="Reason (shown in the history)"
        value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      <Button disabled={!slot || move.isPending} onClick={() => move.mutate()}>Move to this time</Button>
      <Alert error={move.error} />
    </div>
  );
}

/** Everything about one booking, and what an admin can do with it now. */
export function BookingPanel({ booking }: { booking: BookingDetail }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [mode, setMode] = useState('');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [voucher, setVoucher] = useState(false);
  const [done, setDone] = useState('');
  const can = (a: string) => booking.actions.includes(a);
  const spaPath = `/api/owner/spas/${booking.spaId}`;
  const refresh = async (message: string) => {
    setMode('');
    setReason('');
    setAmount('');
    setDone(message);
    await qc.invalidateQueries({ queryKey: ['admin-booking', booking.id] });
    await qc.invalidateQueries({ queryKey: ['admin-bookings'] });
    await qc.invalidateQueries({ queryKey: ['admin-booking-spas'] });
  };
  const act = useMutation({
    mutationFn: async (action: string) => {
      if (action === 'approve' || action === 'decline')
        return client.post(`${spaPath}/desk/bookings/${booking.id}/reply`, { accept: action === 'approve', reason: reason.trim() || undefined });
      if (action === 'cancel') return client.post(`${spaPath}/bookings/${booking.id}/cancel`, { reason: reason.trim() });
      if (action === 'refund')
        return client.post(`/api/admin/bookings/${booking.id}/refund`, {
          amountCents: amount ? Math.round(Number(amount) * 100) : undefined,
          reason: reason.trim(),
          voucher
        });
      return client.post(`${spaPath}/bookings/${booking.id}/${action}`);
    },
    onSuccess: (_, action) =>
      refresh(
        {
          approve: 'Accepted for the spa. The guest has been told.',
          decline: 'Declined for the spa. The guest gets a full refund.',
          cancel: 'Cancelled. The guest gets a full refund of anything paid.',
          refund: voucher ? 'Voucher issued.' : 'Refund started. It reaches the guest in 5–7 working days.',
          arrive: 'Checked in.',
          complete: 'Marked completed.',
          'no-show': 'Marked as a no-show.'
        }[action] ?? 'Done.'
      )
  });
  const currency = booking.currency || 'INR';
  const needsReason = mode === 'cancel' || mode === 'refund' || mode === 'decline';
  const amountCents = amount ? Math.round(Number(amount) * 100) : booking.refundableCents;
  const amountOk = !amount || (Number(amount) > 0 && amountCents <= booking.refundableCents);
  const simple: [string, string][] = [['arrive', 'Check in'], ['complete', 'Mark completed'], ['no-show', 'No-show']];

  return (
    <section className="card space-y-5 p-5" aria-labelledby={`booking-${booking.id}`}>
      <header className="space-y-1">
        <p className="text-sm text-slate-600">{booking.reference} · booking {booking.id}</p>
        <h2 id={`booking-${booking.id}`} className="text-xl font-semibold">
          {booking.serviceName || 'Appointment'} at {booking.spaName}
        </h2>
        <p>{when(booking.startTs)} · {statusLabel(booking.status)}
          {booking.spaReply && ['PENDING', 'NEEDS_CONTACT', 'NO_MOBILE'].includes(booking.spaReply) && booking.status === 'CONFIRMED' &&
            ' · waiting for the spa to accept'}
        </p>
        <Link className="text-sm underline text-primary-700" to={`/owner/bookings?spa=${booking.spaId}`}>
          Open {booking.spaName}'s front desk
        </Link>
      </header>

      <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="text-xs uppercase text-slate-500">Guest</dt>
          <dd className="break-words">{booking.customerName || '—'}<br />{booking.customerPhone}<br />{booking.customerEmail}</dd></div>
        <div><dt className="text-xs uppercase text-slate-500">Money</dt>
          <dd>Price {money(booking.priceCents, currency)} · {booking.paymentMode === 'OFFLINE' ? 'pay at spa' : 'online'}<br />
            Paid online {money(booking.paidOnlineCents, currency)} · refunded {money(booking.refundedCents, currency)}<br />
            Still refundable {money(booking.refundableCents, currency)}</dd></div>
        {booking.therapistName && <div><dt className="text-xs uppercase text-slate-500">Therapist</dt><dd>{booking.therapistName}</dd></div>}
        {booking.customerNotes && <div><dt className="text-xs uppercase text-slate-500">Guest's notes</dt><dd className="break-words">{booking.customerNotes}</dd></div>}
        {booking.cancellationReason && <div><dt className="text-xs uppercase text-slate-500">Cancelled because</dt><dd>{booking.cancellationReason}</dd></div>}
      </dl>

      <div className="space-y-3">
        <h3 className="font-semibold">Actions</h3>
        {booking.actions.length === 0 && <p className="text-slate-600">Nothing can be changed on this booking now.</p>}
        <div className="flex flex-wrap gap-2">
          {can('approve') && <Button disabled={act.isPending} onClick={() => act.mutate('approve')}>Accept for the spa</Button>}
          {can('decline') && <Button variant="secondary" onClick={() => setMode('decline')}>Decline for the spa</Button>}
          {can('move') && <Button variant="secondary" onClick={() => setMode(mode === 'move' ? '' : 'move')}>Change time</Button>}
          {simple.filter(([a]) => can(a)).map(([a, text]) => (
            <Button key={a} variant="secondary" disabled={act.isPending}
              onClick={() => window.confirm(`${text}?`) && act.mutate(a)}>{text}</Button>
          ))}
          {can('cancel') && <Button variant="secondary" onClick={() => setMode('cancel')}>Cancel booking</Button>}
          {can('refund') && isFinance(user?.roles) && <Button variant="secondary" onClick={() => setMode('refund')}>Refund</Button>}
        </div>
        {mode === 'move' && <MoveBooking booking={booking} onDone={() => void refresh('Moved to the new time. The guest has been told.')} />}
        {needsReason && (
          <form className="space-y-2 rounded-xl border p-3" onSubmit={(e) => { e.preventDefault(); act.mutate(mode); }}>
            {mode === 'refund' && (
              <>
                <label className="block space-y-1">
                  <span className="text-sm">Amount in {currency} (leave empty for all {money(booking.refundableCents, currency)})</span>
                  <input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </label>
                {!amountOk && <p className="text-rose-700">Up to {money(booking.refundableCents, currency)}.</p>}
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={voucher} onChange={(e) => setVoucher(e.target.checked)} />
                  Give a voucher instead of money back
                </label>
              </>
            )}
            {mode === 'cancel' && <p className="text-sm text-slate-600">The guest is told and gets a full refund of anything paid.</p>}
            <label className="block space-y-1">
              <span className="text-sm">Reason (the guest may see it)</span>
              <input className={`${field} w-full`} value={reason} maxLength={mode === 'decline' ? 300 : 500} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={act.isPending || (mode !== 'decline' && !reason.trim()) || !amountOk}>
                {mode === 'refund' ? `Refund ${money(amountCents, currency)}` : mode === 'cancel' ? 'Cancel booking' : 'Decline'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setMode('')}>Back</Button>
            </div>
          </form>
        )}
        <Alert error={act.error} />
        {done && <p role="status" className="text-emerald-700">{done}</p>}
      </div>

      {(booking.payments.length > 0 || booking.refunds.length > 0) && (
        <div className="space-y-2">
          <h3 className="font-semibold">Payments and refunds</h3>
          <ul className="space-y-1 text-sm">
            {booking.payments.map((p) => (
              <li key={'p' + p.id}>Payment {p.id} · {p.gateway} · {statusLabel(p.status)} · {money(p.amountCents, p.currency)}
                {p.refundedCents > 0 && ` · refunded ${money(p.refundedCents, p.currency)}`}</li>
            ))}
            {booking.refunds.map((r) => (
              <li key={'r' + r.id}>Refund {r.id} · {statusLabel(r.status)} · {money(r.amountCents, r.currency)}
                {r.voucherCode && ` · voucher ${r.voucherCode}`}{r.reason && ` · ${r.reason}`}</li>
            ))}
          </ul>
        </div>
      )}
      {booking.history.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">History</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {booking.history.map((h, i) => (
              <li key={i}>{when(h.at)} · {h.actor || 'system'} · {statusLabel(h.action)}{h.reason && ` · ${h.reason}`}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function SpaList({ onPick }: { onPick: (spa: SpaRow) => void }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const spas = useQuery({
    queryKey: ['admin-booking-spas', q],
    queryFn: async () => (await client.get<SpaRow[]>('/api/admin/bookings/spas', { params: { q: q || undefined } })).data
  });
  return (
    <div className="space-y-3">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
        <input className={`${field} min-w-0 flex-1`} aria-label="Find a spa" placeholder="Spa name, city or ID"
          value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Button type="submit">Find spa</Button>
      </form>
      {spas.isPending && <p role="status">Loading spas…</p>}
      <Alert error={spas.error} />
      <ul className="grid gap-2 sm:grid-cols-2">
        {spas.data?.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onPick(s)} className="w-full rounded-xl border bg-white p-3 text-left hover:border-primary-700">
              <span className="block font-medium">{s.name}</span>
              <span className="block text-sm text-slate-600">{[s.city, `spa ${s.id}`].filter(Boolean).join(' · ')}</span>
              <span className="block text-sm">
                {s.bookings} booking{s.bookings === 1 ? '' : 's'} · {s.upcoming} upcoming
                {s.awaitingSpa > 0 && <span className="text-amber-700"> · {s.awaitingSpa} waiting for the spa</span>}
                {s.openRefunds > 0 && <span className="text-rose-700"> · {s.openRefunds} refund{s.openRefunds === 1 ? '' : 's'} open</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Admin › Bookings: every booking on the platform, or one spa's, and what can be done with each. */
export default function AdminBookings() {
  const { user } = useAuth();
  const allowed = isOps(user?.roles);
  // Links from the dashboard open a filtered list: ?status=AWAITING_SPA, ?view=spas.
  const [params] = useSearchParams();
  const [view, setView] = useState<'all' | 'spas'>(params.get('view') === 'spas' ? 'spas' : 'all');
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState(STATUS_FILTERS.some(([v]) => v === params.get('status')) ? params.get('status')! : '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [spa, setSpa] = useState<SpaRow | undefined>(() => {
    const id = Number(params.get('spa'));
    return id ? { id, name: params.get('spaName') || `Spa ${id}`, bookings: 0, upcoming: 0, awaitingSpa: 0, openRefunds: 0 } : undefined;
  });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number>();

  const list = useQuery({
    queryKey: ['admin-bookings', q, status, from, to, spa?.id, page],
    enabled: allowed,
    queryFn: async () =>
      (await client.get<BookingPage>('/api/admin/bookings', {
        params: { q: q || undefined, status: status || undefined, from: from || undefined, to: to || undefined, spaId: spa?.id, page }
      })).data
  });
  const detail = useQuery({
    queryKey: ['admin-booking', selected],
    enabled: allowed && selected != null,
    queryFn: async () => (await client.get<BookingDetail>(`/api/admin/bookings/${selected}`)).data
  });

  if (!allowed)
    return (
      <div className="mx-auto max-w-xl space-y-3 p-8">
        <h1 className="text-2xl font-bold">Admin access required</h1>
        <Link to="/">Go home</Link>
      </div>
    );
  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Bookings</h1>
        <p className="text-slate-600">Every booking at every spa. Open one to accept, move, cancel or refund it.</p>
      </div>
      <nav aria-label="Bookings view" className="flex flex-wrap gap-2">
        {([['all', 'All bookings'], ['spas', 'By spa']] as const).map(([v, text]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
            className={`rounded-xl border px-4 py-2 ${view === v ? 'bg-primary-700 text-white' : 'bg-white'}`}>{text}</button>
        ))}
      </nav>
      {view === 'spas' ? (
        <SpaList onPick={(s) => { setSpa(s); setPage(0); setSelected(undefined); setView('all'); }} />
      ) : (
        <>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setPage(0); setQ(typed.trim()); }}>
            <input className={`${field} min-w-0 flex-1`} aria-label="Search bookings" value={typed} onChange={(e) => setTyped(e.target.value)}
              placeholder="Reference, guest name, email or mobile, or spa" />
            <select className={field} aria-label="Status" value={status} onChange={(e) => { setPage(0); setStatus(e.target.value); }}>
              {STATUS_FILTERS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
            </select>
            <label className="text-sm">From<input type="date" className={`${field} block`} value={from} onChange={(e) => { setPage(0); setFrom(e.target.value); }} /></label>
            <label className="text-sm">To<input type="date" className={`${field} block`} value={to} onChange={(e) => { setPage(0); setTo(e.target.value); }} /></label>
            <Button type="submit">Search</Button>
          </form>
          {spa && (
            <p className="flex flex-wrap items-center gap-3 rounded-xl bg-primary-50 px-3 py-2">
              Showing {spa.name} only
              <Link className="underline" to={`/owner/bookings?spa=${spa.id}`}>Open its front desk</Link>
              <button type="button" className="underline" onClick={() => { setSpa(undefined); setPage(0); }}>Show every spa</button>
            </p>
          )}
          {spa && <SpaStatus key={spa.id} spaId={spa.id} />}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="space-y-2">
              {list.isPending && <p role="status">Loading bookings…</p>}
              <Alert error={list.error} />
              {list.data && <p className="text-sm text-slate-600">{list.data.total} booking{list.data.total === 1 ? '' : 's'}</p>}
              <ul className="space-y-2">
                {list.data?.items.map((b) => (
                  <li key={b.id}>
                    <button type="button" aria-pressed={selected === b.id} onClick={() => setSelected(b.id)}
                      className={`w-full rounded-xl border p-3 text-left ${selected === b.id ? 'border-primary-700 bg-primary-50' : 'bg-white'}`}>
                      <span className="block font-medium">{b.spaName} · {b.serviceName}</span>
                      <span className="block text-sm">{when(b.startTs)} · {statusLabel(b.status)}
                        {b.refundStatus && !['NONE', 'NOT_REQUESTED'].includes(b.refundStatus) && ` · refund ${statusLabel(b.refundStatus)}`}</span>
                      <span className="block break-words text-sm text-slate-600">
                        {b.reference} · {[b.customerName, b.customerPhone].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {list.data && list.data.pages > 1 && (
                <div className="flex items-center gap-2">
                  <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                  <span className="text-sm">Page {page + 1} of {list.data.pages}</span>
                  <Button variant="secondary" disabled={page + 1 >= list.data.pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </div>
              )}
            </div>
            <div>
              {selected == null && <p className="card p-6 text-slate-600">Choose a booking to see it and act on it.</p>}
              {detail.isPending && selected != null && <p role="status">Loading booking…</p>}
              <Alert error={detail.error} />
              {detail.data && <BookingPanel key={detail.data.id} booking={detail.data} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
