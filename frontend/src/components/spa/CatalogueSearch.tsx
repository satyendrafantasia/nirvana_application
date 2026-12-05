import { rememberPosition } from '../../pages/SpaSearch/searchLocation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import Button from '../common/Button';

type Option = { name: string; spas: number };
type Options = { cities: Option[]; treatments: Option[] };

const FILTERS = ['openNow', 'minRating', 'maxPrice', 'sort'] as const;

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
function Field({ id, label, icon, list, value, placeholder, onChange, onClear, action }: {
  id: string; label: string; icon: keyof typeof ICONS; list?: string; value: string; placeholder: string;
  onChange: (v: string) => void; onClear: () => void; action?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (refocus === id) { refocus = null; input.current?.focus(); }
  }, [id]);
  return (
    <div className="catalogue-field">
      <label htmlFor={id}>{label}</label>
      <div className="catalogue-input-line">
        {action || <Icon name={icon} />}
        <input ref={input} id={id} list={list} value={value} placeholder={placeholder} autoComplete="off"
          onFocus={e => e.currentTarget.select()} onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); refocus = id; onClear(); } }}
          className="catalogue-input" />
        {value && (
          <button type="button" aria-label={`Clear ${label.toLowerCase()}`} title="Clear"
            onClick={() => { refocus = id; onClear(); input.current?.focus(); }}
            className="catalogue-clear">
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        )}
      </div>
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
  onNearby?: () => void;
  instant?: boolean;
}) {
  const applied = params?.toString() || '';
  const [draft, setDraft] = useState(() => new URLSearchParams(applied));
  useEffect(() => { setDraft(new URLSearchParams(applied)); }, [applied]);
  const [showFilters, setShowFilters] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const termKeys = ['term', 'serviceName', 'spaName', 'q'];
  const query = termKeys.map(k => draft.get(k)).find(Boolean) || '';
  const city = draft.get('city') || '';
  const near = draft.has('near') || (draft.has('centerLat') && draft.has('centerLon'));
  const options = useSearchOptions();
  const [needle, setNeedle] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setNeedle(query.trim()), 220);
    return () => clearTimeout(timer);
  }, [query]);
  const suggestions = useQuery({
    queryKey: ['spa-suggestions', needle], enabled: showSuggestions && needle.length >= 2,
    staleTime: 60000, retry: false,
    queryFn: async ({ signal }) => (await client.get<{ spas: string[]; treatments: string[] }>('/api/spas/search-options',
      { params: { term: needle }, signal })).data
  });
  const groups = [
    { label: 'Treatments', key: 'serviceName', names: suggestions.data?.treatments },
    { label: 'Spas', key: 'spaName', names: suggestions.data?.spas }
  ];
  const choices = showSuggestions && needle === query.trim() && needle.length >= 2
    ? groups.flatMap(g => (Array.isArray(g.names) ? g.names : []).map(name => ({ name, key: g.key, label: g.label }))) : [];
  const change = (updates: Record<string, string>, apply = false) => {
    const next = new URLSearchParams(draft);
    next.delete('page');
    for (const [k, v] of Object.entries(updates)) {
      if (v.trim()) next.set(k, v); else next.delete(k);
    }
    setDraft(next);
    if (apply) onSearch(next);
  };
  const setTerm = (key: string, name: string, apply = false) => {
    change({ term: '', q: '', serviceName: '', spaName: '', [key]: name }, apply);
    setActive(-1);
  };
  const select = (i: number) => {
    const choice = choices[i];
    if (choice) { setTerm(choice.key, choice.name, instant); setShowSuggestions(false); }
  };
  const geoRun = useRef(0);
  useEffect(() => () => { geoRun.current++; }, []);
  const locate = () => {
    if (!navigator.geolocation) { setError('Location is unavailable. Enter an area or city.'); return; }
    const run = ++geoRun.current;
    setError(''); setBusy(true);
    navigator.geolocation.getCurrentPosition(({coords}) => {
      if (run !== geoRun.current) return;
      setBusy(false);
      change({city: '', near: rememberPosition(coords), centerLat: '', centerLon: '',
        radiusKm: '3', sort: 'distance'}, true);
    }, () => {
      if (run !== geoRun.current) return;
      setBusy(false); setError('Location is unavailable. Enter an area or city to search.');
    }, {timeout: 10000, maximumAge: 300000});
  };
  const count = FILTERS.filter(k => draft.get(k) && (k !== 'openNow' || draft.get(k) === 'true')).length;
  const cities = Array.isArray(options.data?.cities) ? options.data.cities : [];
  const popular = Array.isArray(options.data?.treatments) ? options.data.treatments.slice(0, 6) : [];
  const sorts: [string,string][] = [...SORTS, ['price_asc','Lowest treatment price']];
  if (near) sorts.push(['distance','Nearest']);
  return <form role="search" aria-label="Find a spa" className="catalogue-form" onSubmit={e => {
    e.preventDefault(); setShowSuggestions(false); onSearch(draft);
  }}>
    <div className="catalogue-bar">
      <div className="catalogue-field" onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setShowSuggestions(false);
      }}>
        <label htmlFor="search-term">Treatment or spa name</label>
        <div className="catalogue-input-line">
          <Icon name="search" />
          <input id="search-term" ref={input} role="combobox" aria-autocomplete="list" aria-controls={listId}
            aria-expanded={choices.length > 0} aria-activedescendant={choices[active] ? listId + active : undefined}
            maxLength={100} autoComplete="off" placeholder="e.g. Deep tissue massage" value={query}
            className="catalogue-input"
            onFocus={() => setShowSuggestions(true)} onChange={e => { setTerm('term', e.target.value); setShowSuggestions(true); }}
            onKeyDown={e => {
              if (e.key === 'Escape') { e.preventDefault(); setShowSuggestions(false); setActive(-1); }
              if (choices.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
                e.preventDefault(); setActive(e.key === 'ArrowDown' ? (active + 1) % choices.length : (active <= 0 ? choices.length - 1 : active - 1));
              }
              if (e.key === 'Enter' && choices[active]) { e.preventDefault(); select(active); }
            }} />
          {query && <button type="button" aria-label="Clear treatment or spa name" className="catalogue-clear"
            onClick={() => { setTerm('term', '', instant); input.current?.focus(); }}>×</button>}
        </div>
        <div id={listId} role="listbox" aria-label="Search suggestions" hidden={!choices.length}
          className="absolute inset-x-0 top-full z-30 max-h-64 overflow-auto rounded-2xl border bg-white p-2 shadow-lg">
          {groups.map(g => choices.some(c => c.key === g.key) && <div role="group" aria-label={g.label} key={g.key}>
            <p className="px-3 pt-2 text-xs font-semibold text-slate-500">{g.label}</p>
            {choices.map((c, i) => c.key === g.key && <button key={c.name} id={listId+i} role="option" aria-selected={active === i}
              tabIndex={-1} type="button" onMouseDown={e => e.preventDefault()} onClick={() => select(i)}
              className={'block w-full rounded-lg px-3 py-2 text-left hover:bg-primary-50 ' + (active === i ? 'bg-primary-50' : '')}>{c.name}</button>)}
          </div>)}
        </div>
      </div>
      <div className="catalogue-area">
        <Field id="search-city" label="Area or city" icon="pin" list="search-cities" value={near ? 'Current location' : city}
          action={<button type="button" onClick={locate} disabled={busy} aria-label="Use my location" title="Use my location" className="catalogue-location-pin"><Icon name="pin" /></button>}
          placeholder="e.g. Sector 46, Gurgaon" onChange={x => { geoRun.current++; setBusy(false); change({
            city: near ? x.replace('Current location','') : x, near:'', centerLat:'', centerLon:'', radiusKm:'',
            sort: draft.get('sort') === 'distance' ? '' : draft.get('sort') || '' }); }}
          onClear={() => change({city:'', near:'', centerLat:'', centerLon:'', radiusKm:'', sort: draft.get('sort') === 'distance' ? '' : draft.get('sort') || ''}, instant)} />
      </div>
      <Button type="submit" className="catalogue-submit !rounded-full"><Icon name="search" />Search</Button>
    </div>
    {error && <p role="alert">{error}</p>}
    <datalist id="search-cities">{cities.map(c => <option key={c.name} value={c.name}>{c.spas} {c.spas === 1 ? 'spa' : 'spas'}</option>)}</datalist>
    <div className="catalogue-tools">
      <button type="button" className={pill(!!count) + ' md:hidden'} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters ({count})</button>
      <div className={(showFilters ? 'flex' : 'hidden') + ' order-last w-full flex-wrap items-center gap-2 md:order-none md:flex md:w-auto'}>
        <button type="button" aria-pressed={draft.get('openNow') === 'true'} className={pill(draft.get('openNow') === 'true')}
          onClick={() => change({openNow: draft.get('openNow') === 'true' ? '' : 'true'}, instant)}><Icon name="clock" />Open now</button>
        <PillSelect name="minRating" label="Minimum rating" options={RATINGS} value={draft.get('minRating') || ''} onChange={x => change({minRating:x}, instant)} />
        <PillSelect name="maxPrice" label="Treatment price" options={PRICES} value={draft.get('maxPrice') || ''} onChange={x => change({maxPrice:x}, instant)} />
        <PillSelect name="sort" label="Sort by" options={sorts} value={draft.get('sort') || ''} onChange={x => change({sort:x}, instant)} />
        {draft.size > 0 && <button type="button" className="rounded-full px-3 py-2 text-sm font-medium text-slate-600 hover:underline" onClick={() => { setDraft(new URLSearchParams()); if (instant) onSearch(new URLSearchParams()); }}>Clear all</button>}
      </div>
      <button type="button" onClick={onNearby || locate} disabled={!onNearby && busy} className="catalogue-nearby">
        <span><Icon name="pin" /></span>Spas near me
      </button>
    </div>
    {busy && <p role="status">Finding your location…</p>}
    {!!popular.length && !query && <div className="catalogue-popular hidden md:flex"><span>Popular:</span>
      {popular.map(t => <button key={t.name} type="button" onClick={() => setTerm('serviceName',t.name,true)}>{t.name}</button>)}</div>}
  </form>;
}
