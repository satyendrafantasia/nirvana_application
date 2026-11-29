import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import BookingAlertQueue from '../../features/BookingAlertQueue';
import SpaPicker, { useSpaList, type PickedSpa } from '../../components/admin/SpaPicker';

type Sla = { target: number; achieved: number; windowMinutes: number; errorBudgetRemaining: number; incidents: number };
type Ops = {
  availabilitySla: Sla;
  notificationSla: Sla;
  compliance: { pendingKyc: number; unverifiedSpas: number; dataErasureQueued: number };
  payouts: { pendingPayouts: number; settledPayouts: number };
  content: { activeSpasWithoutMedia: number; totalMediaAssets: number };
  alerts: { type: string; severity: string; message: string; count: number }[];
};
type Override = {
  id: number; spaId: number; bookingId?: number; overrideType: string; status: string; payload?: string;
  requestedBy?: string; resolvedBy?: string; resolvedAt?: string; resolutionNotes?: string;
};

const field = 'rounded-xl border px-3 py-2';
const pct = (v: number) => `${(v * (v <= 1 ? 100 : 1)).toFixed(1)}%`;
function Alert({ error }: { error: unknown }) {
  return error ? <p role="alert" className="text-rose-700">{errorMessage(error)}</p> : null;
}
function Section({ id, title, children, note }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-3 p-5" aria-labelledby={id}>
      <div><h2 id={id} className="text-xl font-semibold">{title}</h2>{note && <p className="text-sm text-slate-600">{note}</p>}</div>
      {children}
    </section>
  );
}

/** A spa asking to be verified: approve it live, or reject it with a reason the owner sees. */
export function KycRow({ spa }: { spa: PickedSpa }) {
  const qc = useQueryClient();
  const [checked, setChecked] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const decide = useMutation({
    mutationFn: async (approve: boolean): Promise<void> => {
      if (approve) await client.post(`/api/admin/spas/${spa.id}/kyc/approve`, null, { params: { inventoryConfirmed: checked } });
      else await client.post(`/api/admin/spas/${spa.id}/kyc/reject`, null, { params: { reason: reason.trim() } });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['spa-list'] })
  });
  return (
    <li className="space-y-2 rounded-xl border p-3">
      <p className="font-medium">{spa.name}{spa.city ? `, ${spa.city}` : ''} <span className="text-sm text-slate-600">#{spa.id}</span></p>
      <p className="text-sm text-slate-600">
        Asked {spa.kycRequestedAt ? new Date(spa.kycRequestedAt).toLocaleDateString() : ''} ·{' '}
        <Link className="underline" to={`/owner/onboarding?spa=${spa.id}`}>Documents &amp; details</Link> ·{' '}
        <Link className="underline" to={`/spas/${spa.id}`}>Spa page</Link>
      </p>
      {spa.fromLead && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          I confirmed the menu, prices, opening hours and how many guests they can take at once with the spa (it was imported from Google).
        </label>
      )}
      {rejecting ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); decide.mutate(false); }}>
          <input className={`${field} min-w-0 flex-1`} aria-label="Reason the owner will see" placeholder="What's missing or wrong (the owner sees this)"
            maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" disabled={!reason.trim() || decide.isPending}>Reject</Button>
          <Button type="button" variant="secondary" onClick={() => setRejecting(false)}>Back</Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button disabled={decide.isPending || (spa.fromLead && !checked)} onClick={() => decide.mutate(true)}>Approve and publish</Button>
          <Button variant="secondary" onClick={() => setRejecting(true)}>Reject</Button>
        </div>
      )}
      <Alert error={decide.error} />
    </li>
  );
}

function Verification() {
  const queue = useSpaList('', 'WAITING');
  return (
    <Section id="kyc" title="Spas waiting for verification" note="Approving publishes the spa; rejecting tells the owner what to fix.">
      {queue.isPending && <p role="status">Loading…</p>}
      <Alert error={queue.error} />
      {queue.data?.length === 0 && <p className="text-slate-600">No spa is waiting.</p>}
      <ul className="space-y-2">{queue.data?.map((s) => <KycRow key={s.id} spa={s} />)}</ul>
    </Section>
  );
}

function Health() {
  const ops = useQuery({ queryKey: ['ops-dashboard'], queryFn: async () => (await client.get<Ops>('/api/admin/operations/dashboard')).data });
  const d = ops.data;
  return (
    <Section id="health" title="Service health" note="Availability and delivery against their targets, and what needs tidying.">
      <Alert error={ops.error} />
      {d && (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Bookable availability', `${pct(d.availabilitySla.achieved)} (target ${pct(d.availabilitySla.target)})`],
              ['Messages delivered', `${pct(d.notificationSla.achieved)} (target ${pct(d.notificationSla.target)})`],
              ['Spas without photos', String(d.content.activeSpasWithoutMedia)],
              ['Payouts to make', String(d.payouts.pendingPayouts)],
              ['Unverified spas', String(d.compliance.unverifiedSpas)],
              ['Deletion requests queued', String(d.compliance.dataErasureQueued)]
            ].map(([k, v]) => <div key={k}><dt className="text-xs uppercase text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>)}
          </dl>
          {d.alerts.length > 0 && (
            <ul className="space-y-1">
              {d.alerts.map((a) => <li key={a.type} className="rounded-lg bg-amber-50 px-3 py-2 text-sm"><span className="font-medium">{a.severity.toLowerCase()}</span> · {a.message} ({a.count})</li>)}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}

function GoogleListings() {
  const [placeId, setPlaceId] = useState('');
  const [spaId, setSpaId] = useState('');
  const [linkPlace, setLinkPlace] = useState('');
  const imported = useMutation({ mutationFn: async () => (await client.post<{ id: number; name: string }>(`/api/onboarding/google-places/${encodeURIComponent(placeId.trim())}`)).data });
  const approve = useMutation({ mutationFn: () => client.post(`/api/admin/google-places/spas/${spaId.trim()}/approve`) });
  const link = useMutation({ mutationFn: () => client.put(`/api/admin/spas/${spaId.trim()}/google-place`, { googlePlaceId: linkPlace.trim() }) });
  return (
    <Section id="google" title="Google listings" note="For one-off cases; whole cities are imported from Import cities from Google.">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); imported.mutate(); }}>
        <input className={`${field} min-w-0 flex-1`} aria-label="Google place ID" placeholder="Google place ID (ChIJ…)" value={placeId} onChange={(e) => setPlaceId(e.target.value)} />
        <Button type="submit" disabled={!placeId.trim() || imported.isPending}>Import as a spa</Button>
      </form>
      {imported.data && <p role="status" className="text-emerald-700">Imported as spa #{imported.data.id} ({imported.data.name}).</p>}
      <Alert error={imported.error} />
      <div className="flex flex-wrap gap-2">
        <input className={`${field} w-28`} aria-label="Spa ID" placeholder="Spa ID" inputMode="numeric" value={spaId} onChange={(e) => setSpaId(e.target.value.replace(/\D/g, ''))} />
        <Button variant="secondary" disabled={!spaId || approve.isPending} onClick={() => approve.mutate()}>Approve imported spa</Button>
        <input className={`${field} min-w-0 flex-1`} aria-label="Google place ID to link" placeholder="Link to Google place ID" value={linkPlace} onChange={(e) => setLinkPlace(e.target.value)} />
        <Button variant="secondary" disabled={!spaId || !linkPlace.trim() || link.isPending} onClick={() => link.mutate()}>Link</Button>
      </div>
      {(approve.isSuccess || link.isSuccess) && <p role="status" className="text-emerald-700">Saved for spa #{spaId}.</p>}
      <Alert error={approve.error ?? link.error} />
    </Section>
  );
}

function SupportRequests() {
  const qc = useQueryClient();
  const [spa, setSpa] = useState<PickedSpa>();
  const [type, setType] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [details, setDetails] = useState('');
  const list = useQuery({
    queryKey: ['support-overrides', spa?.id],
    enabled: !!spa,
    queryFn: async () => (await client.get<Override[]>('/api/admin/support-overrides', { params: { spaId: spa!.id } })).data
  });
  const create = useMutation({
    mutationFn: () => client.post('/api/admin/support-overrides', { spaId: spa!.id, bookingId: bookingId ? Number(bookingId) : undefined, overrideType: type.trim(), payload: details.trim() || undefined }),
    onSuccess: () => { setType(''); setDetails(''); setBookingId(''); void qc.invalidateQueries({ queryKey: ['support-overrides', spa?.id] }); }
  });
  const resolve = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => client.put(`/api/admin/support-overrides/${id}`, { status, resolutionNotes: 'Decided in Administration' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['support-overrides', spa?.id] })
  });
  return (
    <Section id="overrides" title="Exceptions for a spa" note="Record an exception to the normal rules (a late cancellation waived, a price honoured), and approve or reject it.">
      <SpaPicker value={spa} onChange={setSpa} />
      {spa && (
        <>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <input className={`${field} min-w-0 flex-1`} aria-label="Kind of exception" placeholder="Kind, e.g. LATE_CANCEL_WAIVER" value={type} onChange={(e) => setType(e.target.value)} />
            <input className={`${field} w-32`} aria-label="Booking ID" placeholder="Booking ID" inputMode="numeric" value={bookingId} onChange={(e) => setBookingId(e.target.value.replace(/\D/g, ''))} />
            <input className={`${field} min-w-0 flex-1`} aria-label="Details" placeholder="Details" value={details} onChange={(e) => setDetails(e.target.value)} />
            <Button type="submit" disabled={!type.trim() || create.isPending}>Add</Button>
          </form>
          <Alert error={create.error ?? resolve.error ?? list.error} />
          {list.data?.length === 0 && <p className="text-slate-600">No exceptions recorded for this spa.</p>}
          <ul className="space-y-2">
            {list.data?.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
                <span>{o.overrideType}{o.bookingId ? ` · booking ${o.bookingId}` : ''}{o.payload ? ` · ${o.payload}` : ''} · <span className="font-medium">{o.status.toLowerCase()}</span></span>
                {o.status === 'REQUESTED' && (
                  <span className="flex gap-2">
                    <Button disabled={resolve.isPending} onClick={() => resolve.mutate({ id: o.id, status: 'APPROVED' })}>Approve</Button>
                    <Button variant="secondary" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: o.id, status: 'REJECTED' })}>Reject</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function MessageModeration() {
  const [id, setId] = useState('');
  const [status, setStatus] = useState('REJECTED');
  const [note, setNote] = useState('');
  const save = useMutation({ mutationFn: () => client.post(`/api/messages/messages/${id}/moderate`, { status, note: note.trim() || undefined }) });
  return (
    <Section id="messages" title="Moderate a message" note="Hide or clear a guest–spa chat message someone reported, by its message number.">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input className={`${field} w-32`} aria-label="Message number" placeholder="Message #" inputMode="numeric" value={id} onChange={(e) => setId(e.target.value.replace(/\D/g, ''))} />
        <select className={field} aria-label="Decision" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="REJECTED">Hide it</option><option value="APPROVED">Allow it</option><option value="FLAGGED">Flag for review</option>
        </select>
        <input className={`${field} min-w-0 flex-1`} aria-label="Note" placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" disabled={!id || save.isPending}>Save</Button>
      </form>
      {save.isSuccess && <p role="status" className="text-emerald-700">Saved.</p>}
      <Alert error={save.error} />
    </Section>
  );
}

/** Admin › Approvals, refunds & support. */
export default function Administration() {
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Approvals &amp; support</h1>
        <p className="text-slate-600">
          Refunds are handled in <Link className="underline" to="/admin/payouts">Spa payouts</Link> (the refund worklist) and on each booking in{' '}
          <Link className="underline" to="/admin/bookings">All bookings</Link>. Reviews are in <Link className="underline" to="/admin/reviews">Reviews</Link>.
        </p>
      </div>
      <Verification />
      <section className="card space-y-3 p-5" aria-label="Booking alerts"><BookingAlertQueue /></section>
      <Health />
      <SupportRequests />
      <GoogleListings />
      <MessageModeration />
    </div>
  );
}
