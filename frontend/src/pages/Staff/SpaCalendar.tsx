import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { getSpaServices } from '../../api/spaApi';
import Button from '../../components/common/Button';
import SpaPicker, { type PickedSpa } from '../../components/admin/SpaPicker';

type Appt = { bookingId: number; bookingReference: string; startTs: string; status: string; paymentMode?: string; serviceName?: string; customerName?: string; customerPhone?: string; therapistName?: string };
type Blackout = { id: number; startTs: string; endTs: string; reason?: string };
type Day = { serviceDate: string; serviceId: number; availableUnits?: number; basePriceCents?: number; overridePriceCents?: number; locked?: boolean; note?: string; currency?: string };

const field = 'rounded-xl border px-3 py-2';
const iso = (d: Date) => d.toISOString().slice(0, 10);
const WINDOWS: [string, string][] = [['TODAY', 'Today'], ['ATTENDANCE_PENDING', 'Not closed out'], ['LAST_7_DAYS', 'Last 7 days'], ['LAST_30_DAYS', 'Last 30 days'], ['ALL', 'All']];
const rupees = (c?: number) => (c == null ? '' : (c / 100).toFixed(0));

function Alert({ error }: { error: unknown }) {
  return error ? <p role="alert" className="text-rose-700">{errorMessage(error)}</p> : null;
}

function Appointments({ spa }: { spa: PickedSpa }) {
  const [range, setRange] = useState('TODAY');
  const [page, setPage] = useState(0);
  const list = useQuery({
    queryKey: ['calendar-appts', spa.id, range, page],
    queryFn: async () => (await client.get<{ page: { content: Appt[]; totalPages: number } }>(`/api/admin/spas/${spa.id}/bookings`, { params: { window: range, page, size: 20 } })).data.page
  });
  return (
    <section className="card space-y-3 p-5" aria-labelledby="appts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="appts" className="text-xl font-semibold">Appointments</h2>
        <div className="flex flex-wrap gap-2">
          {WINDOWS.map(([v, t]) => (
            <button key={v} type="button" aria-pressed={range === v} onClick={() => { setRange(v); setPage(0); }}
              className={`rounded-xl border px-3 py-1 ${range === v ? 'bg-primary-700 text-white' : 'bg-white'}`}>{t}</button>
          ))}
        </div>
      </div>
      <Alert error={list.error} />
      {list.data?.content.length === 0 && <p className="text-slate-600">No appointments.</p>}
      <ul className="divide-y text-sm">
        {list.data?.content.map((a) => (
          <li key={a.bookingId} className="flex flex-wrap justify-between gap-2 py-2">
            <span>{new Date(a.startTs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · {a.serviceName}{a.therapistName ? ` with ${a.therapistName}` : ''}</span>
            <span className="text-slate-600">{a.customerName} · {a.status.replaceAll('_', ' ').toLowerCase()} · {a.bookingReference}</span>
          </li>
        ))}
      </ul>
      {list.data && list.data.totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-sm">Page {page + 1} of {list.data.totalPages}</span>
          <Button variant="secondary" disabled={page + 1 >= list.data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </section>
  );
}

function Closures({ spa }: { spa: PickedSpa }) {
  const qc = useQueryClient();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const list = useQuery({
    queryKey: ['blackouts', spa.id],
    queryFn: async () => (await client.get<Blackout[]>('/api/admin/blackouts', { params: { spaId: spa.id } })).data
  });
  const add = useMutation({
    mutationFn: () => client.post('/api/admin/blackouts', {
      spaId: spa.id, startTs: new Date(from).toISOString(), endTs: new Date(to).toISOString(), reason: reason.trim() || undefined
    }),
    onSuccess: () => { setFrom(''); setTo(''); setReason(''); void qc.invalidateQueries({ queryKey: ['blackouts', spa.id] }); }
  });
  const upcoming = (list.data ?? []).filter((b) => Date.parse(b.endTs) > Date.now()).sort((a, b) => Date.parse(a.startTs) - Date.parse(b.startTs));
  return (
    <section className="card space-y-3 p-5" aria-labelledby="closures">
      <h2 id="closures" className="text-xl font-semibold">Closures</h2>
      <p className="text-sm text-slate-600">Times the spa is closed (holidays, renovation). No new bookings are taken then.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <label className="text-sm">From<input type="datetime-local" className={`${field} block`} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm">To<input type="datetime-local" className={`${field} block`} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <input className={`${field} min-w-0 flex-1`} aria-label="Reason" placeholder="Reason, e.g. Diwali" value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button type="submit" disabled={!from || !to || Date.parse(to) <= Date.parse(from) || add.isPending}>Add closure</Button>
      </form>
      <Alert error={add.error ?? list.error} />
      {list.data && upcoming.length === 0 && <p className="text-slate-600">No closures coming up.</p>}
      <ul className="text-sm">
        {upcoming.map((b) => <li key={b.id}>{new Date(b.startTs).toLocaleString()} – {new Date(b.endTs).toLocaleString()}{b.reason ? ` · ${b.reason}` : ''}</li>)}
      </ul>
    </section>
  );
}

function DailyAvailability({ spa }: { spa: PickedSpa }) {
  const qc = useQueryClient();
  const today = new Date();
  const [serviceId, setServiceId] = useState('');
  const [start, setStart] = useState(iso(today));
  const end = iso(new Date(Date.parse(start || iso(today)) + 13 * 86400000));
  const services = useQuery({ queryKey: ['services', spa.id], queryFn: () => getSpaServices(String(spa.id)) });
  const days = useQuery({
    queryKey: ['inventory', spa.id, serviceId, start],
    enabled: !!serviceId && !!start,
    queryFn: async () => (await client.get<{ days: Day[] }>('/api/admin/inventory/calendar', { params: { spaId: spa.id, serviceId, startDate: start, endDate: end } })).data.days
  });
  const save = useMutation({
    mutationFn: (d: Day) => client.post('/api/admin/inventory/day', { ...d, spaId: spa.id, serviceId: Number(serviceId) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['inventory', spa.id, serviceId, start] })
  });
  const byDay = new Map((days.data ?? []).map((d) => [d.serviceDate, d]));
  const dates = Array.from({ length: 14 }, (_, i) => iso(new Date(Date.parse(start) + i * 86400000)));
  return (
    <section className="card space-y-3 p-5" aria-labelledby="inventory">
      <h2 id="inventory" className="text-xl font-semibold">Daily availability &amp; prices</h2>
      <p className="text-sm text-slate-600">Cap how many of a treatment can be booked on a day, change its price for that day, or stop bookings.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">Treatment
          <select className={`${field} block`} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            <option value="">Choose…</option>
            {services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="text-sm">From<input type="date" className={`${field} block`} value={start} onChange={(e) => setStart(e.target.value)} /></label>
      </div>
      <Alert error={days.error ?? save.error} />
      {serviceId && days.data && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-slate-600"><th className="py-1">Day</th><th>Bookable</th><th>Price for the day (₹)</th><th>Stopped</th><th /></tr></thead>
            <tbody>{dates.map((date) => <DayRow key={date} date={date} day={byDay.get(date)} saving={save.isPending} onSave={(d) => save.mutate(d)} />)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DayRow({ date, day, onSave, saving }: { date: string; day?: Day; saving: boolean; onSave: (d: Day) => void }) {
  const [units, setUnits] = useState(day?.availableUnits?.toString() ?? '');
  const [price, setPrice] = useState(rupees(day?.overridePriceCents));
  const [locked, setLocked] = useState(!!day?.locked);
  return (
    <tr className="border-t">
      <td className="py-1">{new Date(date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</td>
      <td><input className="w-20 rounded-lg border px-2 py-1" inputMode="numeric" aria-label={`Bookable on ${date}`} placeholder="any" value={units} onChange={(e) => setUnits(e.target.value.replace(/\D/g, ''))} /></td>
      <td><input className="w-24 rounded-lg border px-2 py-1" inputMode="numeric" aria-label={`Price on ${date}`} placeholder="usual" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} /></td>
      <td><input type="checkbox" aria-label={`Stop bookings on ${date}`} checked={locked} onChange={(e) => setLocked(e.target.checked)} /></td>
      <td><button type="button" className="underline" disabled={saving} onClick={() => onSave({
        serviceDate: date, serviceId: 0, availableUnits: units === '' ? undefined : Number(units),
        basePriceCents: day?.basePriceCents, overridePriceCents: price === '' ? undefined : Number(price) * 100, locked, note: day?.note
      })}>Save</button></td>
    </tr>
  );
}

/** Booking calendar: one spa's appointments, closures and per-day availability. */
export default function SpaCalendar() {
  const [spa, setSpa] = useState<PickedSpa>();
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <h1 className="text-3xl font-bold">Booking calendar</h1>
      <SpaPicker value={spa} onChange={setSpa} />
      {spa && (
        <>
          <Appointments key={'a' + spa.id} spa={spa} />
          <Closures key={'c' + spa.id} spa={spa} />
          <DailyAvailability key={'d' + spa.id} spa={spa} />
        </>
      )}
    </div>
  );
}
