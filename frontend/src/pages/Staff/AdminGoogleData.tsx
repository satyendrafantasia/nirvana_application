import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin } from '../../auth/roles';

export type GoogleDataStatus = {
  configured: boolean; running: boolean; creditFloor: number; credits?: number | null; stoppedReason?: string | null;
  spasWithListing: number; spasDone: number; spasNotFound: number; spasFailed: number; reviewsStored: number;
  pagesPlanned: number; pagesDone: number; pagesFailed: number; leadsCreated: number; leadsTotal: number;
};

const n = (v: number) => new Intl.NumberFormat('en-IN').format(v);
const pct = (part: number, whole: number) => (whole ? Math.min(100, Math.round((part / whole) * 100)) : 0);

function Progress({ label, part, whole, detail }: { label: string; part: number; whole: number; detail: string }) {
  const value = pct(part, whole);
  return (
    <section className="card space-y-2 p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{label}</h2>
        <span className="text-sm text-slate-600">{whole ? `${value}%` : 'Not started'}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <div className="h-full rounded-full bg-primary-600" style={{ width: `${value}%` }} />
      </div>
      <p className="text-sm text-slate-600">{detail}</p>
    </section>
  );
}

/** Admin › Google data: collect listed spas' reviews and details, then new spa leads by city, through scrape.do. */
export default function AdminGoogleData() {
  const { user } = useAuth();
  const allowed = isAdmin(user?.roles);
  const qc = useQueryClient();
  const [floor, setFloor] = useState('');
  const status = useQuery({
    queryKey: ['google-data'],
    enabled: allowed,
    queryFn: async () => (await client.get<GoogleDataStatus>('/api/admin/google-data')).data,
    refetchInterval: (q) => (q.state.data?.running ? 10_000 : false)
  });
  const act = useMutation({
    mutationFn: async (what: 'start' | 'pause' | 'retry-failed') =>
      (await client.post('/api/admin/google-data/' + what, what === 'start' && floor.trim() ? { creditFloor: Number(floor) } : undefined)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['google-data'] })
  });
  if (!allowed) return <div className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Admin access required</h1></div>;
  const s = status.data;
  const spasLeft = s ? s.spasWithListing - s.spasDone - s.spasNotFound - s.spasFailed : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Google data</h1>
        <p className="text-slate-600">
          Collects each listed spa's Google Maps details and its 40 newest reviews, then searches tier 1 and tier 2 cities
          for new spas to add as leads. Spa pages then show the stored reviews instead of asking Google every time.
          Each request costs 10 scrape.do credits.
        </p>
      </div>
      {status.isError && <p role="alert">{errorMessage(status.error)}</p>}
      {s && !s.configured && (
        <p role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-900">
          SCRAPEDO_TOKEN is not set on the server. Add it to app.env and restart the app to use this page.
        </p>
      )}
      {s && (
        <>
          <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <p className="font-semibold">{s.running ? 'Collecting…' : 'Stopped'}</p>
              <p className="text-sm text-slate-600">
                {s.credits != null ? `${n(s.credits)} credits left this month` : 'Credits unknown'} · stops by itself at {n(s.creditFloor)}
              </p>
              {!s.running && s.stoppedReason && <p className="text-sm text-slate-600">{s.stoppedReason}</p>}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              {!s.running && (
                <label className="text-sm">
                  <span className="block text-slate-600">Stop at credits</span>
                  <input type="number" min={0} step={1000} className="w-32 rounded-xl border px-3 py-2" placeholder={String(s.creditFloor)}
                    value={floor} onChange={(e) => setFloor(e.target.value)} />
                </label>
              )}
              {s.running
                ? <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('pause')}>Pause</Button>
                : <Button disabled={act.isPending || !s.configured} onClick={() => act.mutate('start')}>Start collecting</Button>}
            </div>
          </section>
          {act.isError && <p role="alert">{errorMessage(act.error)}</p>}

          <Progress label="Listed spas: details and reviews" part={s.spasDone + s.spasNotFound + s.spasFailed} whole={s.spasWithListing}
            detail={`${n(s.spasDone)} of ${n(s.spasWithListing)} spas done · ${n(s.reviewsStored)} reviews stored`
              + (s.spasNotFound ? ` · ${n(s.spasNotFound)} not on Google any more` : '')
              + (s.spasFailed ? ` · ${n(s.spasFailed)} failed` : '')
              + (spasLeft > 0 ? ` · about ${n(spasLeft * 30)} credits to finish` : '')} />
          <Progress label="New spa leads by city" part={s.pagesDone + s.pagesFailed} whole={s.pagesPlanned}
            detail={s.pagesPlanned
              ? `${n(s.pagesDone)} of ${n(s.pagesPlanned)} search pages fetched · ${n(s.leadsCreated)} new leads (${n(s.leadsTotal)} leads in all)`
                + (s.pagesFailed ? ` · ${n(s.pagesFailed)} pages failed` : '')
              : 'Starts once every listed spa is done.'} />
          {(s.spasFailed > 0 || s.pagesFailed > 0) && (
            <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('retry-failed')}>Try failed ones again</Button>
          )}
        </>
      )}
    </div>
  );
}
