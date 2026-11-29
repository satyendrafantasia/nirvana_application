import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

export type Coupon = {
  id: number; code: string; discountType: 'PERCENTAGE' | 'FLAT'; percentOff?: number; amountOffCents?: number;
  maxDiscountCents?: number; minOrderCents?: number; validFrom: string; validTo: string;
  maxUsesPerUser?: number; maxUsesGlobal?: number; spaId?: number; active: boolean; timesUsed: number;
};

const field = 'rounded-xl border px-3 py-2';
const inr = (c?: number) => (c == null ? '' : `₹${(c / 100).toLocaleString('en-IN')}`);
const toLocal = (iso: string) => iso.slice(0, 16);
const fromRupees = (v: string) => (v.trim() === '' ? undefined : Math.round(Number(v) * 100));
const num = (v: string) => (v.trim() === '' ? undefined : Number(v));

export const describe = (c: Coupon) =>
  (c.discountType === 'PERCENTAGE' ? `${c.percentOff}% off${c.maxDiscountCents ? ` (up to ${inr(c.maxDiscountCents)})` : ''}` : `${inr(c.amountOffCents)} off`)
  + (c.minOrderCents ? ` on ${inr(c.minOrderCents)}+` : '');

const live = (c: Coupon, now = Date.now()) => c.active && Date.parse(c.validFrom) <= now && now < Date.parse(c.validTo);

/** Create or change a coupon; the server checks the rules again. */
function CouponForm({ coupon, onDone }: { coupon?: Coupon; onDone: () => void }) {
  const qc = useQueryClient();
  const now = new Date();
  const [f, setF] = useState({
    code: coupon?.code ?? '', discountType: coupon?.discountType ?? 'PERCENTAGE',
    percentOff: coupon?.percentOff?.toString() ?? '', amountOff: coupon?.amountOffCents ? String(coupon.amountOffCents / 100) : '',
    maxDiscount: coupon?.maxDiscountCents ? String(coupon.maxDiscountCents / 100) : '', minOrder: coupon?.minOrderCents ? String(coupon.minOrderCents / 100) : '',
    validFrom: coupon ? toLocal(coupon.validFrom) : toLocal(now.toISOString()),
    validTo: coupon ? toLocal(coupon.validTo) : toLocal(new Date(now.getTime() + 30 * 86400000).toISOString()),
    perUser: coupon?.maxUsesPerUser?.toString() ?? '1', global: coupon?.maxUsesGlobal?.toString() ?? '', spaId: coupon?.spaId?.toString() ?? '',
    active: coupon?.active ?? true
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        code: f.code.trim().toUpperCase(), discountType: f.discountType,
        percentOff: f.discountType === 'PERCENTAGE' ? num(f.percentOff) : undefined,
        amountOffCents: f.discountType === 'FLAT' ? fromRupees(f.amountOff) : undefined,
        maxDiscountCents: fromRupees(f.maxDiscount), minOrderCents: fromRupees(f.minOrder),
        validFrom: new Date(f.validFrom).toISOString(), validTo: new Date(f.validTo).toISOString(),
        maxUsesPerUser: num(f.perUser), maxUsesGlobal: num(f.global), spaId: num(f.spaId), active: f.active
      };
      return coupon ? client.put(`/api/admin/coupons/${coupon.id}`, body) : client.post('/api/admin/coupons', body);
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['coupons'] }); onDone(); }
  });
  return (
    <form className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <label className="text-sm">Code<input className={`${field} block w-full uppercase`} value={f.code} maxLength={64} onChange={(e) => set('code', e.target.value)} /></label>
      <label className="text-sm">Kind
        <select className={`${field} block w-full`} value={f.discountType} onChange={(e) => set('discountType', e.target.value)}>
          <option value="PERCENTAGE">Percent off</option><option value="FLAT">Fixed amount off</option>
        </select>
      </label>
      {f.discountType === 'PERCENTAGE' ? (
        <>
          <label className="text-sm">Percent off<input className={`${field} block w-full`} inputMode="numeric" value={f.percentOff} onChange={(e) => set('percentOff', e.target.value)} /></label>
          <label className="text-sm">At most (₹, optional)<input className={`${field} block w-full`} inputMode="decimal" value={f.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} /></label>
        </>
      ) : (
        <label className="text-sm">Amount off (₹)<input className={`${field} block w-full`} inputMode="decimal" value={f.amountOff} onChange={(e) => set('amountOff', e.target.value)} /></label>
      )}
      <label className="text-sm">Minimum booking (₹, optional)<input className={`${field} block w-full`} inputMode="decimal" value={f.minOrder} onChange={(e) => set('minOrder', e.target.value)} /></label>
      <label className="text-sm">Valid from<input type="datetime-local" className={`${field} block w-full`} value={f.validFrom} onChange={(e) => set('validFrom', e.target.value)} /></label>
      <label className="text-sm">Valid until<input type="datetime-local" className={`${field} block w-full`} value={f.validTo} onChange={(e) => set('validTo', e.target.value)} /></label>
      <label className="text-sm">Uses per guest<input className={`${field} block w-full`} inputMode="numeric" value={f.perUser} onChange={(e) => set('perUser', e.target.value)} /></label>
      <label className="text-sm">Total uses (optional)<input className={`${field} block w-full`} inputMode="numeric" value={f.global} onChange={(e) => set('global', e.target.value)} /></label>
      <label className="text-sm">Only at spa # (optional)<input className={`${field} block w-full`} inputMode="numeric" value={f.spaId} onChange={(e) => set('spaId', e.target.value)} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Active</label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={!f.code.trim() || save.isPending}>{coupon ? 'Save changes' : 'Create coupon'}</Button>
        <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
      </div>
      {save.isError && <p role="alert" className="text-rose-700 sm:col-span-2">{errorMessage(save.error)}</p>}
    </form>
  );
}

/** Admin › Coupons: codes guests enter at checkout. */
export default function Coupons() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Coupon | 'new'>();
  const list = useQuery({ queryKey: ['coupons'], queryFn: async () => (await client.get<Coupon[]>('/api/admin/coupons')).data });
  const retire = useMutation({
    mutationFn: (c: Coupon) => client.put(`/api/admin/coupons/${c.id}`, { ...c, active: !c.active }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['coupons'] })
  });
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-3xl font-bold">Coupons</h1><p className="text-slate-600">Codes guests enter at checkout.</p></div>
        {!editing && <Button onClick={() => setEditing('new')}>New coupon</Button>}
      </div>
      {editing && <CouponForm key={editing === 'new' ? 'new' : editing.id} coupon={editing === 'new' ? undefined : editing} onDone={() => setEditing(undefined)} />}
      {list.isPending && <p role="status">Loading…</p>}
      {(list.isError || retire.isError) && <p role="alert" className="text-rose-700">{errorMessage(list.error ?? retire.error)}</p>}
      {list.data?.length === 0 && <p className="card p-6 text-slate-600">No coupons yet.</p>}
      <ul className="space-y-2">
        {list.data?.map((c) => (
          <li key={c.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-mono font-semibold">{c.code} <span className={`ml-2 font-sans text-sm ${live(c) ? 'text-emerald-700' : 'text-slate-500'}`}>{live(c) ? 'live' : c.active ? 'not in its dates' : 'retired'}</span></p>
              <p className="text-sm text-slate-600">
                {describe(c)} · {new Date(c.validFrom).toLocaleDateString()}–{new Date(c.validTo).toLocaleDateString()} · used {c.timesUsed}{c.maxUsesGlobal ? ` of ${c.maxUsesGlobal}` : ''}{c.spaId ? ` · spa #${c.spaId} only` : ''}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditing(c)}>Edit</Button>
              <Button variant="secondary" disabled={retire.isPending} onClick={() => retire.mutate(c)}>{c.active ? 'Retire' : 'Reactivate'}</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
