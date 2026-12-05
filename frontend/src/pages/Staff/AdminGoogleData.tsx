import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin } from '../../auth/roles';
import GooglePhotoPrefetchPanel from './GooglePhotoPrefetchPanel';
import SpaWebsitePanel from './SpaWebsitePanel';

export type GoogleDataStatus = {
  configured: boolean; running: boolean; scope?: 'ALL' | 'SELECTED'; autoOnboard: boolean; creditFloor: number;
  credits?: number | null; stoppedReason?: string | null;
  workers: number; busyWorkers: number; spasOnboarded: number;
  spasWithListing: number; spasDone: number; spasNotFound: number; spasFailed: number; reviewsStored: number;
  pagesPlanned: number; pagesDone: number; pagesFailed: number; leadsCreated: number; leadsTotal: number;
};

export type CityProgress = {
  name: string; tier: number; lat: number; lng: number; radiusKm: number; areaKm: number; custom: boolean;
  pagesPlanned: number; pagesDone: number; pagesFailed: number; pagesPending: number;
  leadsCreated: number; spasOnboarded: number; spasListed: number; priority: number; details: boolean;
};

type Imported = { name: string; listed: boolean; radiusKm: number; areaKm: number; areas: number; pagesAdded: number; pagesQueued: number };

const n = (v: number) => new Intl.NumberFormat('en-IN').format(v);
const pct = (part: number, whole: number) => (whole ? Math.min(100, Math.round((part / whole) * 100)) : 0);

type PlanRequest = { city: string; radiusKm?: number; areaKm: number; again: boolean };
type Preview = { name: string; radiusKm: number; areaKm: number; areas: number; pagesQueued: number; needsLookup: boolean };

const AREA_SIZES = [
  { km: 4, label: '4 km areas (most cities)' },
  { km: 3, label: '3 km areas' },
  { km: 2, label: '2 km areas (crowded centres, finds more)' }
];
const TIERS: Record<number, string> = { 0: 'Your place', 1: 'Tier 1', 2: 'Tier 2', 3: 'Holiday town' };

function cityState(c: CityProgress): { label: string; tone: string } {
  if (!c.pagesPlanned) return { label: 'Not started', tone: 'text-slate-500' };
  if (c.pagesPending > 0) return c.priority > 0 ? { label: 'Importing', tone: 'text-primary-700' } : { label: 'In the all-cities run', tone: 'text-slate-600' };
  return { label: 'Done', tone: 'text-emerald-700' };
}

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

/** Admin › Google data: import spas city by city (or everywhere at once) through scrape.do, then their Google details. */
export default function AdminGoogleData() {
  const { user } = useAuth();
  const allowed = isAdmin(user?.roles);
  const qc = useQueryClient();
  const [floor, setFloor] = useState('');
  const [autoOnboard, setAutoOnboard] = useState<boolean | null>(null);
  const [place, setPlace] = useState('');
  const [areaKm, setAreaKm] = useState(4);
  const [radius, setRadius] = useState('');
  const [details, setDetails] = useState(true);
  const [filter, setFilter] = useState('');
  const previewForm = useRef<HTMLFormElement>(null);
  const [rescan, setRescan] = useState(false);
  const [request, setRequest] = useState<PlanRequest | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const status = useQuery({
    queryKey: ['google-data'],
    enabled: allowed,
    queryFn: async () => (await client.get<GoogleDataStatus>('/api/admin/google-data')).data,
    refetchInterval: (q) => (q.state.data?.running ? 5_000 : false)
  });
  const running = !!status.data?.running;
  const cities = useQuery({
    queryKey: ['google-data', 'cities'],
    enabled: allowed,
    queryFn: async () => (await client.get<CityProgress[]>('/api/admin/google-data/cities')).data,
    refetchInterval: running ? 10_000 : false
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['google-data'] });
  const act = useMutation({
    mutationFn: async (what: 'start' | 'pause' | 'retry-failed') =>
      (await client.post('/api/admin/google-data/' + what, what === 'start'
        ? { creditFloor: floor.trim() ? Number(floor) : undefined, autoOnboard: autoOnboard ?? undefined }
        : undefined)).data,
    onSuccess: refresh
  });
  const preview = useQuery({
    queryKey: ['google-data', 'import-preview', request],
    enabled: allowed && request !== null,
    queryFn: async () => (await client.post<Preview>('/api/admin/google-data/preview', request)).data,
    retry: false
  });
  const importCity = useMutation({
    mutationFn: async (plan: PlanRequest & { expectedPages: number }) =>
      (await client.post<Imported>('/api/admin/google-data/import', {
        ...plan, details,
        creditFloor: floor.trim() ? Number(floor) : undefined,
        autoOnboard: autoOnboard ?? undefined
      })).data,
    onSuccess: (r) => {
      setDone(`${r.name} · ${n(r.pagesQueued)} searches queued for this import.`);
      setRequest(null);
      setPlace('');
      setRescan(false);
      refresh();
    },
    onError: () => { setRequest(null); }
  });
  function showPreview(city: string, again = false) {
    importCity.reset();
    setDone(null);
    setPlace(city);
    setRescan(again);
    setRequest({ city, again, areaKm, radiusKm: radius.trim() ? Number(radius) : undefined });
  }
  const list = useMemo(() => cities.data ?? [], [cities.data]);
  const shown = useMemo(() => {
    const key = filter.trim().toLowerCase();
    return key ? list.filter((c) => c.name.toLowerCase().includes(key)) : list;
  }, [list, filter]);

  if (!allowed) return <div className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Admin access required</h1></div>;
  const s = status.data;
  const spasLeft = s ? s.spasWithListing - s.spasDone - s.spasNotFound - s.spasFailed : 0;
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Google data</h1>
        <p className="text-slate-600">
          Finds spas on Google Maps and lists the ones that aren't on Nirvana yet. Import a city or area of your choice: it is divided
          into small areas and each area is searched for spas and massage places. Or search all {list.length || 150} cities at once.
          Then each listed spa's Google details and 5 newest reviews are collected (20 credits a spa).
          Up to 10 requests run at once; each costs 10 scrape.do credits.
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
              <p className="font-semibold">
                {s.running
                  ? `${s.scope === 'SELECTED' ? 'Importing the cities you chose' : 'Searching all cities'}… (${s.busyWorkers} of ${s.workers} requests running)`
                  : 'Stopped'}
              </p>
              <p className="text-sm text-slate-600">
                {s.credits != null ? `${n(s.credits)} credits left this month` : 'Credits unknown'} · stops by itself at {n(s.creditFloor)}
              </p>
              {!s.running && s.stoppedReason && <p className="text-sm text-slate-600">{s.stoppedReason}</p>}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm">
                <span className="block text-slate-600">Stop at credits</span>
                <input type="number" min={0} step={1000} className="w-32 rounded-xl border px-3 py-2" placeholder={String(s.creditFloor)}
                  value={floor} onChange={(e) => setFloor(e.target.value)} disabled={s.running} />
              </label>
              {s.running
                ? <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('pause')}>Pause</Button>
                : <Button variant="secondary" disabled={act.isPending || !s.configured} onClick={() => act.mutate('start')}>Search all cities</Button>}
            </div>
          </section>
          {act.isError && <p role="alert">{errorMessage(act.error)}</p>}

          <section className="card space-y-4 p-5">
            <h2 className="text-lg font-semibold">Import a city or area</h2>
            <form ref={previewForm} className="grid gap-3 md:grid-cols-[2fr_1.4fr_1fr_auto] md:items-end"
              onSubmit={(e) => { e.preventDefault(); if (place.trim()) showPreview(place.trim(), rescan); }}>
              <label className="text-sm">
                <span className="block text-slate-600">City or area</span>
                <input list="google-data-cities" className="w-full rounded-xl border px-3 py-2" placeholder="Rishikesh, or Sector 29, Gurugram"
                  value={place} onChange={(e) => { setPlace(e.target.value); setRescan(false); setRequest(null); }} maxLength={100} />
                <datalist id="google-data-cities">{list.map((c) => <option key={c.name} value={c.name} />)}</datalist>
              </label>
              <label className="text-sm">
                <span className="block text-slate-600">Divide into</span>
                <select className="w-full rounded-xl border px-3 py-2" value={areaKm} onChange={(e) => { setAreaKm(Number(e.target.value)); setRequest(null); }}>
                  {AREA_SIZES.map((a) => <option key={a.km} value={a.km}>{a.label}</option>)}
                </select>
              </label>
              <label className="text-sm">
                <span className="block text-slate-600">Search out to (km)</span>
                <input type="number" min={1} max={30} className="w-full rounded-xl border px-3 py-2" value={radius}
                  placeholder="City default" onChange={(e) => { setRadius(e.target.value); setRequest(null); }} />
              </label>
              <Button type="submit" disabled={importCity.isPending || !s.configured || !place.trim()}>
                Preview searches
              </Button>
            </form>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={autoOnboard ?? s.autoOnboard} onChange={(e) => setAutoOnboard(e.target.checked)} />
                List new spas straight away
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} />
                Then collect Google details and 5 newest reviews for the spas there (20 credits a spa)
              </label>
            </div>
            {request && preview.isFetching && <p role="status">Checking the search queue…</p>}
            {request && preview.isError && <p role="alert">{errorMessage(preview.error)}</p>}
            {request && preview.isSuccess && !preview.isFetching && (
              <div className="space-y-2">
                <p role="status">
                  {preview.data.name} · {n(preview.data.areas)} areas of {preview.data.areaKm} km out to {preview.data.radiusKm} km.
                  {' '}{n(preview.data.pagesQueued)} searches to queue · {n(preview.data.pagesQueued * 10)} search credits.
                  {preview.data.needsLookup && ' Locating this place adds 10 credits when you import.'}
                  {' '}Additional result pages{details ? ' and spa details' : ''} can use more credits.
                </p>
                <Button type="button" disabled={importCity.isPending || !s.configured}
                  onClick={() => importCity.mutate({ ...request, expectedPages: preview.data.pagesQueued })}>
                  {importCity.isPending ? 'Importing…' : request.again ? 'Confirm search again' : 'Confirm import'}
                </Button>
              </div>
            )}
            {importCity.isError && <p role="alert" className="text-sm text-red-700">{errorMessage(importCity.error)}</p>}
            {done && !importCity.isError && <p role="status" className="text-sm text-emerald-800">{done}</p>}
          </section>

          <Progress label="New spas found" part={s.pagesDone + s.pagesFailed} whole={s.pagesPlanned}
            detail={s.pagesPlanned
              ? `${n(s.pagesDone)} of ${n(s.pagesPlanned)} searches done · ${n(s.leadsCreated)} new spas found, ${n(s.spasOnboarded)} listed`
                + ` (${n(s.leadsTotal)} leads in all)` + (s.pagesFailed ? ` · ${n(s.pagesFailed)} searches failed` : '')
              : 'Nothing searched yet.'} />
          <Progress label="Listed spas: details and reviews" part={s.spasDone + s.spasNotFound + s.spasFailed} whole={s.spasWithListing}
            detail={`${n(s.spasDone)} of ${n(s.spasWithListing)} spas done · ${n(s.reviewsStored)} reviews stored`
              + (s.spasNotFound ? ` · ${n(s.spasNotFound)} not on Google any more` : '')
              + (s.spasFailed ? ` · ${n(s.spasFailed)} failed` : '')
              + (spasLeft > 0 ? ` · about ${n(spasLeft * 20)} credits to finish` : '')
              + ' · starts once the searches are done'} />
          {(s.spasFailed > 0 || s.pagesFailed > 0) && (
            <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('retry-failed')}>Try failed ones again</Button>
          )}

          <GooglePhotoPrefetchPanel />
          <SpaWebsitePanel />

          <section className="card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Cities</h2>
              <input type="search" aria-label="Filter cities" placeholder="Filter cities" className="rounded-xl border px-3 py-2 text-sm"
                value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
            {cities.isError && <p role="alert">{errorMessage(cities.error)}</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-slate-600">
                  <tr>
                    <th className="py-2 pr-3 font-medium">City</th>
                    <th className="py-2 pr-3 font-medium">Spas on Nirvana</th>
                    <th className="py-2 pr-3 font-medium">Searches</th>
                    <th className="py-2 pr-3 font-medium">New spas</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium"><span className="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => {
                    const st = cityState(c);
                    const finished = c.pagesPlanned > 0 && c.pagesPending === 0;
                    return (
                      <tr key={c.name} className="border-t">
                        <td className="py-2 pr-3">
                          <span className="font-medium">{c.name}</span>
                          <span className="block text-xs text-slate-500">{TIERS[c.tier] ?? ''} · out to {c.radiusKm} km</span>
                        </td>
                        <td className="py-2 pr-3">{n(c.spasListed)}</td>
                        <td className="py-2 pr-3">{c.pagesPlanned ? `${n(c.pagesDone)} of ${n(c.pagesPlanned)}` : '–'}</td>
                        <td className="py-2 pr-3">{c.pagesPlanned ? `${n(c.leadsCreated)} found, ${n(c.spasOnboarded)} listed` : '–'}</td>
                        <td className={`py-2 pr-3 ${st.tone}`}>{st.label}</td>
                        <td className="py-2 text-right">
                          {!(c.pagesPending > 0 && c.priority > 0) && (
                            <Button variant="secondary" size="sm" disabled={importCity.isPending || !s.configured}
                              aria-label={`${finished ? 'Search again' : 'Import'} ${c.name}`}
                              onClick={() => { showPreview(c.name, finished); previewForm.current?.querySelector('input')?.focus(); }}>
                              {finished ? 'Search again' : 'Import'}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">
              Select a city to preview its searches. Search again checks the chosen area for newly opened spas.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
