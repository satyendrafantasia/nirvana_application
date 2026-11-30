import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import Button from '../common/Button';

type Option = { name: string; spas: number };
type Options = { cities: Option[]; treatments: Option[] };

const TEXT = ['spaName', 'city', 'serviceName'] as const;
const FILTERS = ['openNow', 'minRating', 'maxPrice', 'sort'] as const;
type Key = (typeof TEXT)[number] | (typeof FILTERS)[number];
type Values = Record<Key, string>;

const RATINGS: [string, string][] = [['', 'Any rating'], ['4', '4★ & up'], ['4.5', '4.5★ & up'], ['3', '3★ & up']];
const PRICES: [string, string][] = [['', 'Any price'], ['1000', 'Up to ₹1,000'], ['2000', 'Up to ₹2,000'], ['3500', 'Up to ₹3,500'], ['5000', 'Up to ₹5,000']];
const SORTS: [string, string][] = [['', 'Recommended'], ['rating_desc', 'Highest rated'], ['name_asc', 'Name, A–Z']];

/** Suggestions for the city and treatment boxes; the form works without them. */
export function useSearchOptions() {
  return useQuery({
    queryKey: ['search-options'],
    staleTime: 60 * 60 * 1000,
    retry: false,
    queryFn: async () => (await client.get<Options>('/api/spas/search-options')).data
  });
}

export const toParams = (v: Values) => {
  const out = new URLSearchParams();
  for (const k of [...TEXT, ...FILTERS]) if (v[k].trim()) out.set(k, v[k].trim());
  return out;
};

const pill = (on: boolean) =>
  `rounded-full border px-4 py-2 text-sm transition ${on ? 'border-primary-700 bg-primary-50 text-primary-800' : 'border-slate-200 bg-white hover:border-primary-600'}`;

/** A filter shown as a pill: its current choice is the label, and it reads as "on" when narrowed. */
function PillSelect({ name, label, value, options, onChange }: {
  name: string; label: string; value: string; options: [string, string][]; onChange: (v: string) => void;
}) {
  return (
    <label className={`${pill(!!value)} relative inline-flex cursor-pointer items-center gap-1 pr-8`}>
      <span className="sr-only">{label}</span>
      <select name={name} value={value} onChange={(e) => onChange(e.target.value)}
        className="cursor-pointer appearance-none bg-transparent pr-1 focus:outline-none">
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <span aria-hidden="true" className="pointer-events-none absolute right-3 text-xs">▾</span>
    </label>
  );
}

/** The box to put the cursor back in once the results page has redrawn the form. */
let refocus: string | null = null;

/** A search box with a × that empties it, shown once there is something to clear. */
function Field({ id, label, icon, list, value, placeholder, onChange, onClear }: {
  id: string; label: string; icon: string; list?: string; value: string; placeholder: string;
  onChange: (v: string) => void; onClear: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (refocus === id) { refocus = null; input.current?.focus(); }
  }, [id]);
  return (
    <div className="relative min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</label>
      <span aria-hidden="true" className="pointer-events-none absolute bottom-3 left-3 text-slate-400">{icon}</span>
      <input ref={input} id={id} list={list} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); refocus = id; onClear(); } }}
        className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-9 pr-10 focus:border-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-100" />
      {value && (
        <button type="button" aria-label={`Clear ${label.toLowerCase()}`} title="Clear"
          onClick={() => { refocus = id; onClear(); input.current?.focus(); }}
          className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      )}
    </div>
  );
}

/**
 * The spa search: what you're looking for (spa, city, treatment) in one bar, and quick filters under it.
 * With {@code instant}, changing a filter searches straight away (the results page); otherwise it waits
 * for Search (the home page, which navigates).
 */
export default function CatalogueSearch({ params, onSearch, onNearby, instant = false }: {
  params?: URLSearchParams;
  onSearch: (filters: URLSearchParams) => void;
  onNearby: () => void;
  instant?: boolean;
}) {
  const get = (k: string) => params?.get(k) ?? '';
  const [v, setV] = useState<Values>({
    spaName: get('spaName'), city: get('city'), serviceName: get('serviceName') || get('q'),
    openNow: get('openNow'), minRating: get('minRating'), maxPrice: get('maxPrice'), sort: get('sort')
  });
  const options = useSearchOptions();
  const set = (k: Key, value: string, apply = false) => {
    const next = { ...v, [k]: value };
    setV(next);
    if (apply && instant) onSearch(toParams(next));
  };
  // On the results page, clearing a box that was part of the search updates the results.
  const clear = (k: Key) => set(k, '', instant && !!get(k).trim());
  const narrowed = FILTERS.some((k) => v[k]) || TEXT.some((k) => v[k].trim());
  const cities = Array.isArray(options.data?.cities) ? options.data.cities : [];
  const treatments = Array.isArray(options.data?.treatments) ? options.data.treatments : [];
  const popular = treatments.slice(0, 6);
  return (
    <form role="search" aria-label="Find a spa" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSearch(toParams(v)); }}>
      <div className="grid items-end gap-3 md:grid-cols-[1.3fr_1fr_1fr_auto]">
        <Field id="search-spa" label="Spa" icon="🔍" value={v.spaName} placeholder="Spa name"
          onChange={(x) => set('spaName', x)} onClear={() => clear('spaName')} />
        <Field id="search-city" label="Area or city" icon="📍" list="search-cities" value={v.city} placeholder="Sector 46, Gurgaon"
          onChange={(x) => set('city', x)} onClear={() => clear('city')} />
        <Field id="search-treatment" label="Treatment" icon="💆" list="search-treatments" value={v.serviceName} placeholder="Massage, facial…"
          onChange={(x) => set('serviceName', x)} onClear={() => clear('serviceName')} />
        <Button type="submit" className="h-[50px] px-8">Search</Button>
      </div>
      <datalist id="search-cities">
        {cities.map((c) => <option key={c.name} value={c.name}>{`${c.spas} spa${c.spas === 1 ? '' : 's'}`}</option>)}
      </datalist>
      <datalist id="search-treatments">
        {treatments.map((t) => <option key={t.name} value={t.name} />)}
      </datalist>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={v.openNow === 'true'} className={pill(v.openNow === 'true')}
          onClick={() => set('openNow', v.openNow === 'true' ? '' : 'true', true)}>
          <span aria-hidden="true">🕒 </span>Open now
        </button>
        <PillSelect name="minRating" label="Minimum rating" value={v.minRating} options={RATINGS} onChange={(x) => set('minRating', x, true)} />
        <PillSelect name="maxPrice" label="Starting price" value={v.maxPrice} options={PRICES} onChange={(x) => set('maxPrice', x, true)} />
        <PillSelect name="sort" label="Sort by" value={v.sort} options={SORTS} onChange={(x) => set('sort', x, true)} />
        {narrowed && (
          <button type="button" className="px-2 text-sm underline"
            onClick={() => { const clear = { spaName: '', city: '', serviceName: '', openNow: '', minRating: '', maxPrice: '', sort: '' }; setV(clear); if (instant) onSearch(new URLSearchParams()); }}>
            Clear all
          </button>
        )}
        <button type="button" className="ml-auto text-sm font-medium text-primary-700 underline" onClick={onNearby}>
          <span aria-hidden="true">📍 </span>Spas near me
        </button>
      </div>

      {popular.length > 0 && !v.serviceName && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          Popular:
          {popular.map((t) => (
            <button key={t.name} type="button" className="rounded-full bg-slate-100 px-3 py-1 hover:bg-primary-50"
              onClick={() => { const next = { ...v, serviceName: t.name }; setV(next); onSearch(toParams(next)); }}>
              {t.name}
            </button>
          ))}
        </p>
      )}
    </form>
  );
}
