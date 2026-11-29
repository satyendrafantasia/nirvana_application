import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import SpaPicker, { type PickedSpa } from '../../components/admin/SpaPicker';

type Summary = { completedBookings?: number; cancelledBookings?: number; upcomingBookings?: number; grossRevenueCents?: number; averageRating?: number };
type Revenue = { period: string; revenueCents: number };
type Breakdown = { totalBookings: number; totalServed: number; totalCancelled: number; dailyRevenue: Revenue[]; weeklyRevenue: Revenue[]; monthlyRevenue: Revenue[] };

const inr = (c = 0) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(c / 100);
const VIEWS: [keyof Breakdown, string][] = [['dailyRevenue', 'By day'], ['weeklyRevenue', 'By week'], ['monthlyRevenue', 'By month']];

/** Earnings per period: one series, one hue, each bar labelled on hover, with a table view. */
export function RevenueChart({ rows }: { rows: Revenue[] }) {
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.revenueCents));
  if (rows.length === 0) return <p className="text-slate-600">No earnings in this period.</p>;
  return (
    <div className="space-y-2">
      <button type="button" className="text-sm underline" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show as table'}</button>
      {table ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-600"><th className="py-1">Period</th><th>Earned</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.period} className="border-t"><td className="py-1">{r.period}</td><td>{inr(r.revenueCents)}</td></tr>)}</tbody>
        </table>
      ) : (
        <>
          <div className="flex h-40 items-end gap-[2px] border-b border-slate-200" role="img"
            aria-label={`Earnings: ${rows.map((r) => `${r.period} ${inr(r.revenueCents)}`).join(', ')}`}>
            {rows.map((r) => (
              <div key={r.period} className="group relative flex h-full flex-1 items-end justify-center">
                <div className="w-full max-w-8 rounded-t bg-primary-600 group-hover:bg-primary-800"
                  style={{ height: `${(r.revenueCents / max) * 100}%`, minHeight: r.revenueCents ? 2 : 0 }} />
                <div role="tooltip" className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs text-white group-hover:block">
                  {r.period}: {inr(r.revenueCents)}
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-between text-xs text-slate-500"><span>{rows[0].period}</span><span>{rows[rows.length - 1].period}</span></div>
        </>
      )}
    </div>
  );
}

/** Spa analytics: totals and earnings over time for one spa. */
export default function SpaAnalytics() {
  const [spa, setSpa] = useState<PickedSpa>();
  const [view, setView] = useState<keyof Breakdown>('dailyRevenue');
  const summary = useQuery({
    queryKey: ['spa-analytics', spa?.id],
    enabled: !!spa,
    queryFn: async () => (await client.get<Summary>(`/api/admin/analytics/spa/${spa!.id}`)).data
  });
  const breakdown = useQuery({
    queryKey: ['spa-booking-analytics', spa?.id],
    enabled: !!spa,
    queryFn: async () => (await client.get<Breakdown>(`/api/admin/spas/${spa!.id}/bookings/analytics`)).data
  });
  const s = summary.data;
  const b = breakdown.data;
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <h1 className="text-3xl font-bold">Spa analytics</h1>
      <SpaPicker value={spa} onChange={setSpa} />
      {(summary.isError || breakdown.isError) && <p role="alert" className="text-rose-700">{errorMessage(summary.error || breakdown.error)}</p>}
      {s && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Totals">
          {[
            ['Earned (all time)', inr(s.grossRevenueCents)],
            ['Completed visits', String(s.completedBookings ?? 0)],
            ['Upcoming', String(s.upcomingBookings ?? 0)],
            ['Cancelled', String(s.cancelledBookings ?? 0)],
            ['Rating', s.averageRating ? `★ ${s.averageRating}` : '—']
          ].map(([k, v]) => <div key={k} className="card p-4"><p className="text-sm text-slate-600">{k}</p><p className="text-2xl font-semibold">{v}</p></div>)}
        </section>
      )}
      {b && (
        <section className="card space-y-3 p-5" aria-labelledby="earnings">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="earnings" className="text-xl font-semibold">Earnings</h2>
            <div className="flex gap-2">
              {VIEWS.map(([v, t]) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                  className={`rounded-xl border px-3 py-1 ${view === v ? 'bg-primary-700 text-white' : 'bg-white'}`}>{t}</button>
              ))}
            </div>
          </div>
          <p className="text-sm text-slate-600">{b.totalBookings} bookings · {b.totalServed} served · {b.totalCancelled} cancelled</p>
          <RevenueChart rows={b[view] as Revenue[]} />
        </section>
      )}
    </div>
  );
}
