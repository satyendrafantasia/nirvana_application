import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin, isOps } from '../../auth/roles';
import Exports from '../../components/admin/Exports';

type Metric = { key: string; label: string; unit: 'COUNT' | 'MONEY' | 'PERCENT'; value: number; previous: number };
type DayPoint = { day: string; bookings: number; valueCents: number };
type Waiting = { key: string; label: string; count: number; link: string };
type SpaLine = { spaId: number; name: string; city?: string; count: number; valueCents: number };
export type Dashboard = {
  range: { period: string; from: string; to: string; previousFrom: string; zone: string };
  metrics: Metric[];
  days: DayPoint[];
  waiting: Waiting[];
  topSpas: SpaLine[];
  slowToAccept: SpaLine[];
  spaCancellations: SpaLine[];
  generatedAt: string;
};

export const PERIODS: [string, string, string][] = [
  ['TODAY', 'Today', 'yesterday'],
  ['WEEK', 'Last 7 days', 'the 7 days before'],
  ['MONTH', 'This month', 'the same days last month'],
  ['DAYS_30', 'Last 30 days', 'the 30 days before']
];

const inr = (cents: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(cents / 100);
export const formatMetric = (unit: Metric['unit'], v: number) =>
  unit === 'MONEY' ? inr(v) : unit === 'PERCENT' ? `${v.toFixed(1)}%` : new Intl.NumberFormat('en-IN').format(v);

/** Higher is better for most numbers; for refunds, cancellations and no-shows lower is better. */
const LOWER_IS_BETTER = ['refunded', 'cancelRate', 'noShowRate'];

/** "+12% vs yesterday", with whether that change is good news. */
export function change(m: Metric): { text: string; tone: 'good' | 'bad' | 'flat' } {
  const diff = m.value - m.previous;
  if (diff === 0) return { text: 'no change', tone: 'flat' };
  const better = LOWER_IS_BETTER.includes(m.key) ? diff < 0 : diff > 0;
  const tone = better ? 'good' : 'bad';
  if (m.unit === 'PERCENT') return { text: `${diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)} pts`, tone };
  if (m.previous === 0) return { text: `+${formatMetric(m.unit, diff)}`, tone };
  return { text: `${diff > 0 ? '+' : '−'}${Math.round((Math.abs(diff) / m.previous) * 100)}%`, tone };
}

function StatTile({ m, against }: { m: Metric; against: string }) {
  const c = change(m);
  return (
    <div className="card space-y-1 p-4">
      <p className="text-sm text-slate-600">{m.label}</p>
      <p className="text-2xl font-semibold text-slate-900">{formatMetric(m.unit, m.value)}</p>
      <p className="text-xs text-slate-600">
        <span className={c.tone === 'good' ? 'text-emerald-700' : c.tone === 'bad' ? 'text-rose-700' : ''}>
          {c.tone === 'good' ? '▲ ' : c.tone === 'bad' ? '▼ ' : ''}{c.text}
        </span>{' '}
        vs {against} ({formatMetric(m.unit, m.previous)})
      </p>
    </div>
  );
}

/** Bookings made per day: one series, so one hue and no legend; each bar names its day and count on hover. */
export function BookingsChart({ days }: { days: DayPoint[] }) {
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...days.map((d) => d.bookings));
  const label = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return (
    <section className="card space-y-3 p-4" aria-labelledby="bookings-per-day">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="bookings-per-day" className="font-semibold">Bookings made per day</h2>
        <button type="button" className="text-sm underline" onClick={() => setTable((t) => !t)}>
          {table ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {table ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-600"><th className="py-1">Day</th><th>Bookings</th><th>Value</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day} className="border-t"><td className="py-1">{label(d.day)}</td><td>{d.bookings}</td><td>{inr(d.valueCents)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div>
          <div className="flex h-40 items-end gap-[2px] border-b border-slate-200" role="img"
            aria-label={`Bookings per day: ${days.map((d) => `${label(d.day)} ${d.bookings}`).join(', ')}`}>
            {days.map((d) => (
              <div key={d.day} className="group relative flex h-full flex-1 items-end justify-center">
                <div className="w-full max-w-6 rounded-t bg-primary-600 group-hover:bg-primary-800"
                  style={{ height: `${(d.bookings / max) * 100}%`, minHeight: d.bookings ? 2 : 0 }} />
                <div role="tooltip" className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs text-white group-hover:block">
                  {label(d.day)}: {d.bookings} booking{d.bookings === 1 ? '' : 's'} · {inr(d.valueCents)}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>{days[0] && label(days[0].day)}</span>
            <span>busiest day: {max === 1 && days.every((d) => d.bookings === 0) ? 'none' : `${max} bookings`}</span>
            <span>{days.length > 1 && label(days[days.length - 1].day)}</span>
          </div>
        </div>
      )}
    </section>
  );
}

function SpaList({ title, rows, empty, value, money }: { title: string; rows: SpaLine[]; empty: string; value: string; money?: boolean }) {
  return (
    <section className="card space-y-2 p-4">
      <h2 className="font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-600">{empty}</p>
      ) : (
        <ol className="space-y-1 text-sm">
          {rows.map((s) => (
            <li key={s.spaId} className="flex flex-wrap justify-between gap-2">
              <Link className="underline" to={`/admin/bookings?spa=${s.spaId}&spaName=${encodeURIComponent(s.name)}`}>{s.name}{s.city ? `, ${s.city}` : ''}</Link>
              <span className="text-slate-700">{s.count} {value}{money && s.valueCents ? ` · ${inr(s.valueCents)}` : ''}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Admin › Dashboard: how the business is doing, and what needs someone now. */
export default function AdminDashboard() {
  const { user } = useAuth();
  const allowed = isOps(user?.roles);
  const [period, setPeriod] = useState('TODAY');
  const data = useQuery({
    queryKey: ['admin-dashboard', period],
    enabled: allowed,
    refetchInterval: 5 * 60 * 1000,
    queryFn: async () => (await client.get<Dashboard>('/api/admin/dashboard', { params: { period } })).data
  });
  const against = PERIODS.find(([p]) => p === period)?.[2] ?? 'the period before';
  if (!allowed)
    return (
      <div className="mx-auto max-w-xl space-y-3 p-8">
        <h1 className="text-2xl font-bold">Admin access required</h1>
        <Link to="/">Go home</Link>
      </div>
    );
  const d = data.data;
  const urgent = d?.waiting.filter((w) => w.key !== 'liveSpas') ?? [];
  const live = d?.waiting.find((w) => w.key === 'liveSpas');
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Dashboard</h1>
          <p className="text-slate-600">
            {live ? `${formatMetric('COUNT', live.count)} spas live. ` : ''}
            {d && `Updated ${new Date(d.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}, ${d.range.zone} days.`}
          </p>
        </div>
        {isAdmin(user?.roles) && <Link className="rounded-xl border bg-white px-4 py-2" to="/admin/deployment-status">Deployment status</Link>}
        <nav aria-label="Period" className="flex flex-wrap gap-2">
          {PERIODS.map(([p, text]) => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
              className={`rounded-xl border px-4 py-2 ${period === p ? 'bg-primary-700 text-white' : 'bg-white'}`}>{text}</button>
          ))}
        </nav>
      </div>
      {data.isPending && <p role="status">Loading the dashboard…</p>}
      {data.isError && <p role="alert" className="text-rose-700">{errorMessage(data.error)}</p>}
      {d && (
        <>
          <section aria-labelledby="needs-attention" className="space-y-2">
            <h2 id="needs-attention" className="text-lg font-semibold">Needs someone now</h2>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {urgent.map((w) => (
                <li key={w.key}>
                  <Link to={w.link}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 hover:border-primary-700 ${w.count > 0 ? 'bg-amber-50' : 'bg-white'}`}>
                    <span>{w.label}</span>
                    <span className="text-xl font-semibold">{formatMetric('COUNT', w.count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Key numbers" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {d.metrics.map((m) => <StatTile key={m.key} m={m} against={against} />)}
          </section>
          <BookingsChart days={d.days} />
          <div className="grid gap-4 lg:grid-cols-3">
            <SpaList title="Most booked spas" rows={d.topSpas} value="bookings" money empty="No bookings in this period." />
            <SpaList title="Slow to accept bookings" rows={d.slowToAccept} value="waiting" empty="Every spa has answered its bookings." />
            <SpaList title="Spas cancelling on guests" rows={d.spaCancellations} value="cancelled" empty="No spa cancelled on a guest in this period." />
          </div>
          <Exports />
        </>
      )}
    </div>
  );
}
