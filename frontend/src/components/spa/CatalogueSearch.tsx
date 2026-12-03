import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  `inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-medium sm:px-4 sm:text-sm transition duration-200 focus-within:ring-2 focus-within:ring-primary-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 ${on
    ? 'border-primary-900 bg-primary-900 text-white shadow-[0_8px_18px_-8px_rgba(32,53,35,0.7)]'
    : 'border-[#20352314] bg-white/80 text-primary-900 shadow-sm backdrop-blur hover:-translate-y-px hover:border-primary-300 hover:bg-white hover:shadow-md'}`;

/** Line icons for the search bar and filters; decorative, so hidden from screen readers. */
const ICONS: Record<'search' | 'pin' | 'spark' | 'clock' | 'chevron', ReactNode> = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>,
  pin: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>,
  spark: <><path d="M12 3c.6 3.9 2.1 5.4 6 6-3.9.6-5.4 2.1-6 6-.6-3.9-2.1-5.4-6-6 3.9-.6 5.4-2.1 6-6z" /><path d="M18.5 15.5c.3 1.6.9 2.2 2.5 2.5-1.6.3-2.2.9-2.5 2.5-.3-1.6-.9-2.2-2.5-2.5 1.6-.3 2.2-.9 2.5-2.5z" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  chevron: <path d="M7 10l5 5 5-5" />
};
const Icon = ({ name, className = 'h-4 w-4' }: { name: keyof typeof ICONS; className?: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {ICONS[name]}
  </svg>
);

/** A filter shown as a pill: its current choice is the label, and it reads as "on" when narrowed. */
function PillSelect({ name, label, value, options, onChange }: {
  name: string; label: string; value: string; options: [string, string][]; onChange: (v: string) => void;
}) {
  return (
    <label className={`${pill(!!value)} relative cursor-pointer !pr-9`}>
      <span className="sr-only">{label}</span>
      <select name={name} value={value} onChange={(e) => onChange(e.target.value)}
        className="cursor-pointer appearance-none bg-transparent pr-1 focus:outline-none">
        {options.map(([v, t]) => <option key={v} value={v} className="bg-white text-primary-900">{t}</option>)}
      </select>
      <span className="pointer-events-none absolute right-3"><Icon name="chevron" className="h-4 w-4 opacity-70" /></span>
    </label>
  );
}

/** The box to put the cursor back in once the results page has redrawn the form. */
let refocus: string | null = null;

/** A search box with a × that empties it, shown once there is something to clear. */
function Field({ id, label, icon, list, value, placeholder, onChange, onClear }: {
  id: string; label: string; icon: keyof typeof ICONS; list?: string; value: string; placeholder: string;
  onChange: (v: string) => void; onClear: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (refocus === id) { refocus = null; input.current?.focus(); }
  }, [id]);
  return (
    <div className="group relative min-w-0 rounded-2xl px-4 py-2.5 transition-colors duration-200 hover:bg-primary-50/70 focus-within:bg-white focus-within:shadow-[0_10px_30px_-12px_rgba(32,53,35,0.35)] focus-within:ring-1 focus-within:ring-primary-200 md:rounded-full md:px-6">
      <label htmlFor={id} className="block cursor-text text-[11px] font-bold uppercase tracking-[0.14em] text-primary-900/70">{label}</label>
      <span aria-hidden="true" className="pointer-events-none absolute bottom-[13px] left-4 text-primary-500 transition-colors group-focus-within:text-primary-700 md:left-6">
        <Icon name={icon} />
      </span>
      <input ref={input} id={id} list={list} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); refocus = id; onClear(); } }}
        className="mt-0.5 w-full border-0 bg-transparent py-1 pl-6 pr-8 text-[15px] font-medium text-primary-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-0" />
      {value && (
        <button type="button" aria-label={`Clear ${label.toLowerCase()}`} title="Clear"
          onClick={() => { refocus = id; onClear(); input.current?.focus(); }}
          className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-primary-50 text-primary-700 hover:bg-primary-100 hover:text-primary-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300">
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
    <form role="search" aria-label="Find a spa" className="space-y-5" onSubmit={(e) => { e.preventDefault(); onSearch(toParams(v)); }}>
      <div className="grid gap-1 rounded-[28px] border border-[#2035231a] bg-white/90 p-2 shadow-[0_18px_40px_-20px_rgba(32,53,35,0.35)] backdrop-blur md:grid-cols-[1.3fr_1fr_1fr_auto] md:items-center md:gap-0 md:rounded-full [&>div+div]:before:absolute [&>div+div]:before:border-[#2035231a] [&>div+div]:before:content-[''] max-md:[&>div+div]:before:inset-x-4 max-md:[&>div+div]:before:top-0 max-md:[&>div+div]:before:border-t md:[&>div+div]:before:left-0 md:[&>div+div]:before:top-1/2 md:[&>div+div]:before:h-8 md:[&>div+div]:before:-translate-y-1/2 md:[&>div+div]:before:border-l">
        <Field id="search-spa" label="Spa" icon="search" value={v.spaName} placeholder="Spa name"
          onChange={(x) => set('spaName', x)} onClear={() => clear('spaName')} />
        <Field id="search-city" label="Area or city" icon="pin" list="search-cities" value={v.city} placeholder="Sector 46, Gurgaon"
          onChange={(x) => set('city', x)} onClear={() => clear('city')} />
        <Field id="search-treatment" label="Treatment" icon="spark" list="search-treatments" value={v.serviceName} placeholder="Massage, facial…"
          onChange={(x) => set('serviceName', x)} onClear={() => clear('serviceName')} />
        <Button type="submit" className="mt-1 h-14 !rounded-full bg-gradient-to-br from-primary-700 to-primary-900 px-8 text-[15px] shadow-[0_12px_24px_-10px_rgba(32,53,35,0.8)] hover:from-primary-600 hover:to-primary-800 md:ml-2 md:mt-0">
          <Icon name="search" className="h-[18px] w-[18px]" />Search
        </Button>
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
          <span className="relative flex">
            <Icon name="clock" />
            {v.openNow === 'true' && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-[#d6f690]" />}
          </span>Open now
        </button>
        <PillSelect name="minRating" label="Minimum rating" value={v.minRating} options={RATINGS} onChange={(x) => set('minRating', x, true)} />
        <PillSelect name="maxPrice" label="Starting price" value={v.maxPrice} options={PRICES} onChange={(x) => set('maxPrice', x, true)} />
        <PillSelect name="sort" label="Sort by" value={v.sort} options={SORTS} onChange={(x) => set('sort', x, true)} />
        {narrowed && (
          <button type="button" className="rounded-full px-3 py-2 text-sm font-medium text-slate-500 underline-offset-4 transition hover:text-primary-900 hover:underline"
            onClick={() => { const clear = { spaName: '', city: '', serviceName: '', openNow: '', minRating: '', maxPrice: '', sort: '' }; setV(clear); if (instant) onSearch(new URLSearchParams()); }}>
            Clear all
          </button>
        )}
        <button type="button" className="group ml-auto inline-flex items-center gap-2 rounded-full py-2 pl-2 pr-3 text-sm font-semibold text-primary-700 transition hover:bg-[#d6f690]/50 hover:text-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300" onClick={onNearby}>
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#d6f690] text-primary-900 transition group-hover:scale-110"><Icon name="pin" /></span>Spas near me
        </button>
      </div>

      {popular.length > 0 && !v.serviceName && (
        <p className="flex flex-wrap items-center gap-2 border-t border-dashed border-[#2035231a] pt-4 text-sm text-slate-600">
          <span className="mr-1 text-[11px] font-bold uppercase tracking-[0.14em] text-primary-900/60">Popular:</span>
          {popular.map((t) => (
            <button key={t.name} type="button" className="rounded-full border border-primary-100 bg-primary-50/60 px-3.5 py-1.5 text-primary-800 transition duration-200 hover:-translate-y-px hover:border-[#c6ed76] hover:bg-[#d6f690]/60 hover:text-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
              onClick={() => { const next = { ...v, serviceName: t.name }; setV(next); onSearch(toParams(next)); }}>
              {t.name}
            </button>
          ))}
        </p>
      )}
    </form>
  );
}
