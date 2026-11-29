import { useState } from 'react';
import client, { errorMessage } from '../../api/client';
import Button from '../common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isFinance } from '../../auth/roles';

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** CSV downloads for accounting: bookings for anyone on the team; refunds and payouts for finance. */
export default function Exports() {
  const { user } = useAuth();
  const finance = isFinance(user?.roles);
  const today = new Date();
  const [from, setFrom] = useState(isoDay(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(isoDay(today));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<unknown>();
  const download = async (kind: string) => {
    setBusy(kind);
    setError(undefined);
    try {
      const r = await client.get(`/api/admin/exports/${kind}.csv`, { params: { from, to }, responseType: 'blob' });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nirvana-${kind}-${from}-to-${to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e);
    } finally {
      setBusy('');
    }
  };
  const kinds: [string, string, boolean][] = [
    ['bookings', 'Bookings (by appointment day)', true],
    ['refunds', 'Refunds (by request day)', finance],
    ['payouts', 'Spa payouts (by statement end)', finance]
  ];
  return (
    <section className="card space-y-3 p-4" aria-labelledby="exports">
      <h2 id="exports" className="font-semibold">Exports</h2>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">From<input type="date" className="block rounded-xl border px-3 py-2" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm">To<input type="date" className="block rounded-xl border px-3 py-2" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {kinds.filter(([, , ok]) => ok).map(([kind, label]) => (
          <Button key={kind} variant="secondary" disabled={!!busy || !from || !to} onClick={() => void download(kind)}>
            {busy === kind ? 'Preparing…' : `${label} · CSV`}
          </Button>
        ))}
      </div>
      <p className="text-xs text-slate-500">Days are India time. Up to a year at a time. Opens in Excel or Google Sheets.</p>
      {error != null && <p role="alert" className="text-rose-700">{errorMessage(error)}</p>}
    </section>
  );
}
