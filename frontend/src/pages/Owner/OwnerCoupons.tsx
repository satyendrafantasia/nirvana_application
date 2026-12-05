import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { showToast } from '../../components/common/Toast';

export type OwnerCoupon = {
  id: number;
  code: string;
  discountType: 'PERCENTAGE' | 'FLAT';
  percentOff?: number;
  amountOffCents?: number;
  maxDiscountCents?: number;
  minOrderCents?: number;
  validFrom: string;
  validTo: string;
  maxUsesPerUser?: number;
  maxUsesGlobal?: number;
  serviceIds: number[];
  active: boolean;
  /** Listed on the public Offers page. */
  showOnOffers?: boolean;
  timesUsed: number;
  state: 'LIVE' | 'SCHEDULED' | 'EXPIRED' | 'USED_UP' | 'OFF';
};
type Service = { id: number; name: string };

const STATE_LABELS: Record<OwnerCoupon['state'], string> = {
  LIVE: 'Live', SCHEDULED: 'Starts later', EXPIRED: 'Expired', USED_UP: 'Used up', OFF: 'Off'
};
const STATE_STYLES: Record<OwnerCoupon['state'], string> = {
  LIVE: 'bg-emerald-50 text-emerald-800', SCHEDULED: 'bg-sky-50 text-sky-800', EXPIRED: 'bg-slate-100 text-slate-700',
  USED_UP: 'bg-amber-50 text-amber-900', OFF: 'bg-slate-100 text-slate-700'
};
const rupees = (cents?: number) => (cents == null ? '' : String(cents / 100));
const toCents = (v: string) => (v.trim() === '' ? undefined : Math.round(Number(v) * 100));
const toInt = (v: string) => (v.trim() === '' ? undefined : Number(v));
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const field = 'w-full min-w-0 rounded-xl border px-3 py-2';

/** "20% off, up to ₹300" or "₹200 off", for the list and the customer-facing summary. */
export function describeCoupon(c: Pick<OwnerCoupon, 'discountType' | 'percentOff' | 'amountOffCents' | 'maxDiscountCents' | 'minOrderCents'>) {
  const inr = (cents: number) => '₹' + (cents / 100).toLocaleString('en-IN');
  const off = c.discountType === 'PERCENTAGE'
    ? `${c.percentOff}% off${c.maxDiscountCents ? `, up to ${inr(c.maxDiscountCents)}` : ''}`
    : `${inr(c.amountOffCents ?? 0)} off`;
  return off + (c.minOrderCents ? ` on bookings of ${inr(c.minOrderCents)} or more` : '');
}

type Draft = {
  code: string; discountType: 'PERCENTAGE' | 'FLAT'; percent: string; amount: string; cap: string; minimum: string;
  from: string; to: string; perCustomer: string; total: string; serviceIds: number[]; showOnOffers: boolean;
};
/** YYYY-MM-DD in the owner's own calendar (not UTC), for date inputs. */
export const localDate = (value: string | number | Date) => new Date(value).toLocaleDateString('en-CA');
const today = () => localDate(Date.now());
const inDays = (n: number) => localDate(Date.now() + n * 86400000);
const blank = (): Draft => ({
  code: '', discountType: 'PERCENTAGE', percent: '10', amount: '', cap: '', minimum: '',
  from: today(), to: inDays(30), perCustomer: '1', total: '', serviceIds: [], showOnOffers: false
});
const fromCoupon = (c: OwnerCoupon): Draft => ({
  code: c.code, discountType: c.discountType, percent: c.percentOff ? String(c.percentOff) : '', amount: rupees(c.amountOffCents),
  cap: rupees(c.maxDiscountCents), minimum: rupees(c.minOrderCents), from: localDate(c.validFrom), to: localDate(c.validTo),
  perCustomer: c.maxUsesPerUser ? String(c.maxUsesPerUser) : '', total: c.maxUsesGlobal ? String(c.maxUsesGlobal) : '',
  serviceIds: c.serviceIds, showOnOffers: !!c.showOnOffers
});

/** Problems in a draft before it goes to the server, in the order the owner would fix them. */
export function draftProblem(d: Draft): string {
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(d.code.trim())) return 'Use 3–32 letters, digits, - or _ for the code.';
  if (d.discountType === 'PERCENTAGE' && !(Number(d.percent) >= 1 && Number(d.percent) <= 90)) return 'Choose 1–90% off.';
  if (d.discountType === 'FLAT' && !(Number(d.amount) >= 1)) return 'Enter at least ₹1 off.';
  if (!d.from || !d.to || d.to < d.from) return 'The end date must be on or after the start date.';
  return '';
}

/** The spa's own discount codes: customers enter them at checkout, at this spa only. */
export default function OwnerCoupons({ spa }: { spa: string }) {
  const api = `/api/owner/spas/${spa}/coupons`;
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['owner-coupons', spa], queryFn: async () => (await client.get<OwnerCoupon[]>(api)).data });
  const services = useQuery({
    queryKey: ['owner-coupon-services', spa],
    queryFn: async () =>
      (await client.get<(Service & { isActive?: boolean })[]>(`/api/spas/${spa}/services`)).data.filter((s) => s.isActive !== false)
  });
  const [editing, setEditing] = useState<OwnerCoupon | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const body = (d: Draft, active = true) => ({
    code: d.code.trim(),
    discountType: d.discountType,
    percentOff: d.discountType === 'PERCENTAGE' ? Number(d.percent) : undefined,
    amountOffCents: d.discountType === 'FLAT' ? toCents(d.amount) : undefined,
    maxDiscountCents: d.discountType === 'PERCENTAGE' ? toCents(d.cap) : undefined,
    minOrderCents: toCents(d.minimum),
    // Whole days in the spa's local calendar: from the start of the first day to the end of the last.
    validFrom: new Date(d.from + 'T00:00:00').toISOString(),
    validTo: new Date(d.to + 'T23:59:59').toISOString(),
    maxUsesPerUser: toInt(d.perCustomer),
    maxUsesGlobal: toInt(d.total),
    serviceIds: d.serviceIds,
    showOnOffers: d.showOnOffers,
    active
  });
  const done = (message: string) => {
    setDraft(null);
    setEditing(null);
    showToast(message, 'success');
    void qc.invalidateQueries({ queryKey: ['owner-coupons', spa] });
  };
  const save = useMutation({
    mutationFn: async (d: Draft) =>
      editing ? (await client.put(`${api}/${editing.id}`, body(d, editing.active))).data : (await client.post(api, body(d))).data,
    onSuccess: () => done(editing ? 'Coupon updated.' : 'Coupon created. Customers can use it at checkout now.')
  });
  const toggle = useMutation({
    mutationFn: async (c: OwnerCoupon) => (await client.put(`${api}/${c.id}`, body(fromCoupon(c), !c.active))).data,
    onSuccess: (_, c) => done(c.active ? `${c.code} turned off.` : `${c.code} turned on.`),
    onError: (e) => showToast(errorMessage(e), 'error')
  });
  const problem = draft ? draftProblem(draft) : '';
  const serviceName = (id: number) => services.data?.find((s) => s.id === id)?.name ?? `Treatment ${id}`;

  return (
    <section className="card space-y-4 p-5" aria-labelledby={`coupons-${spa}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`coupons-${spa}`} className="text-xl font-semibold">Offers &amp; discounts</h2>
          <p className="text-sm text-slate-600">Customers enter a code at checkout. Codes work at your spa only, and the discount comes out of your takings.</p>
        </div>
        {!draft && <Button onClick={() => { save.reset(); setEditing(null); setDraft(blank()); }}>New code</Button>}
      </div>

      {draft && (
        <form
          className="space-y-3 rounded-xl border bg-slate-50 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!problem) save.mutate(draft);
          }}
        >
          <h3 className="font-semibold">{editing ? `Edit ${editing.code}` : 'New discount code'}</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm font-medium">Code</span>
              <input className={field} value={draft.code} disabled={!!editing} maxLength={32}
                onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="e.g. LOTUS20" />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Type</span>
              <select className={field} value={draft.discountType}
                onChange={(e) => set({ discountType: e.target.value as Draft['discountType'] })}>
                <option value="PERCENTAGE">Percentage off</option>
                <option value="FLAT">Fixed amount off</option>
              </select>
            </label>
            {draft.discountType === 'PERCENTAGE' ? (
              <>
                <label className="block space-y-1">
                  <span className="text-sm font-medium">Percent off</span>
                  <input className={field} inputMode="numeric" value={draft.percent} onChange={(e) => set({ percent: e.target.value })} />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm font-medium">Maximum discount (₹, optional)</span>
                  <input className={field} inputMode="decimal" value={draft.cap} onChange={(e) => set({ cap: e.target.value })} />
                </label>
              </>
            ) : (
              <label className="block space-y-1">
                <span className="text-sm font-medium">Amount off (₹)</span>
                <input className={field} inputMode="decimal" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-sm font-medium">Minimum booking value (₹, optional)</span>
              <input className={field} inputMode="decimal" value={draft.minimum} onChange={(e) => set({ minimum: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Starts</span>
              <input className={field} type="date" value={draft.from} onChange={(e) => set({ from: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Ends</span>
              <input className={field} type="date" value={draft.to} min={draft.from} onChange={(e) => set({ to: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Uses per customer (blank = unlimited)</span>
              <input className={field} inputMode="numeric" value={draft.perCustomer} onChange={(e) => set({ perCustomer: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Total uses (blank = unlimited)</span>
              <input className={field} inputMode="numeric" value={draft.total} onChange={(e) => set({ total: e.target.value })} />
            </label>
          </div>
          {!!services.data?.length && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Treatments (none ticked = all treatments)</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {services.data.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm">
                    <input type="checkbox" checked={draft.serviceIds.includes(s.id)}
                      onChange={() => set({ serviceIds: draft.serviceIds.includes(s.id)
                        ? draft.serviceIds.filter((x) => x !== s.id) : [...draft.serviceIds, s.id] })} />
                    {s.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="flex items-start gap-2 rounded-xl border bg-white px-3 py-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={draft.showOnOffers} onChange={(e) => set({ showOnOffers: e.target.checked })} />
            <span>
              <span className="font-medium">Show on my city’s homepage and Offers page</span>
              <span className="block text-slate-600">Anyone can see this code there while it is live. Leave unticked to share it only yourself.</span>
            </span>
          </label>
          {problem && draft.code && <p className="text-sm text-rose-700">{problem}</p>}
          {save.isError && <p role="alert" className="text-sm text-rose-700">{errorMessage(save.error)}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="secondary" onClick={() => { setDraft(null); setEditing(null); }}>Cancel</Button>
            <Button type="submit" disabled={!!problem || save.isPending}>
              {save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Create code'}
            </Button>
          </div>
        </form>
      )}

      {list.isPending && <p role="status">Loading discount codes…</p>}
      {list.isError && <p role="alert" className="text-rose-700">{errorMessage(list.error)}</p>}
      {list.data && list.data.length === 0 && !draft && (
        <p className="rounded-xl border border-dashed p-6 text-center text-slate-600">No discount codes yet.</p>
      )}
      {!!list.data?.length && (
        <ul className="divide-y">
          {list.data.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{c.code}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_STYLES[c.state]}`}>{STATE_LABELS[c.state]}</span>
                  {c.showOnOffers && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800">On Offers page</span>}
                </p>
                <p className="text-sm text-slate-700">{describeCoupon(c)}</p>
                <p className="text-xs text-slate-500">
                  {day(c.validFrom)} – {day(c.validTo)} · used {c.timesUsed}
                  {c.maxUsesGlobal ? ` of ${c.maxUsesGlobal}` : ''} time{c.timesUsed === 1 ? '' : 's'}
                  {c.serviceIds.length ? ` · ${c.serviceIds.map(serviceName).join(', ')}` : ' · all treatments'}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => { save.reset(); setEditing(c); setDraft(fromCoupon(c)); }}>Edit</Button>
                <Button variant="secondary" size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>
                  {c.active ? 'Turn off' : 'Turn on'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
