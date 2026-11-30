import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import client from '../../api/client';
import { getAccount } from '../../api/accountApi';
import { getFeaturedSpas } from '../../api/spaApi';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import SpaCard from '../../components/spa/SpaCard';
import { useSearchOptions } from '../../components/spa/CatalogueSearch';

export default function FeaturedSpas({ userId }: { userId?: string }) {
  const cityKey = 'nirvana.featuredCity.' + (userId || 'guest');
  const [chosen, setChosen] = useState(() => {
    try { return sessionStorage.getItem(cityKey) || ''; } catch { return ''; }
  });
  const [detected, setDetected] = useState('');
  const [draft, setDraft] = useState('');
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState('');
  const attempt = useRef(0);
  const initialCity = useRef(chosen);
  const account = useQuery({ queryKey: ['featured-home-city', userId], enabled: !!userId,
    queryFn: async () => (await getAccount()).homeCity || '' });
  const city = chosen || detected || account.data || '';
  const options = useSearchOptions();
  const results = useQuery({ queryKey: ['featured-spas', city], enabled: !!city, queryFn: () => getFeaturedSpas(city) });

  const locate = useCallback(() => {
    const id = ++attempt.current;
    const finish = (value?: string) => {
      if (attempt.current !== id) return;
      setDetected(value || '');
      setLocating(false);
      setNotice(value ? '' : 'We couldn’t identify your current city. You can choose it below.');
    };
    setChosen('');
    try { sessionStorage.removeItem(cityKey); } catch { /* Storage is optional. */ }
    setNotice('');
    if (!navigator.geolocation) { finish(); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      if (attempt.current !== id) return;
      if (coords.accuracy > 1500) { finish(); return; }
      try {
        const { data } = await client.post<{ city: string | null }>('/api/public/discovery/catalogue-city',
          { latitude: coords.latitude, longitude: coords.longitude });
        finish(data.city || undefined);
      } catch { finish(); }
    }, () => finish(), { maximumAge: 60_000, timeout: 8000 });
  }, [cityKey]);

  useEffect(() => {
    const id = attempt.current;
    if (initialCity.current) return () => { attempt.current++; };
    void navigator.permissions?.query({ name: 'geolocation' }).then(p => {
      if (id === attempt.current && p.state === 'granted') locate();
    }).catch(() => {});
    return () => { attempt.current++; };
  }, [locate]);

  return <section className="mt-12 space-y-5" aria-labelledby="featured-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id="featured-heading" className="text-2xl font-semibold">Featured spas{city && ` in ${city}`}</h2>
        {city && <p className="text-sm text-slate-600">{chosen ? 'Selected city' : detected ? 'Based on your current location' : 'Your saved home city'}</p>}
      </div>
      {city && <Link className="font-semibold underline" to={'/spas?' + new URLSearchParams({ city })}>Browse all spas in {city}</Link>}
    </div>
    <form className="grid items-end gap-3 sm:grid-cols-[minmax(12rem,20rem)_auto_auto] sm:justify-start" onSubmit={e => {
      e.preventDefault();
      if (!draft.trim()) return;
      attempt.current++;
      setLocating(false); setNotice(''); setChosen(draft.trim());
      try { sessionStorage.setItem(cityKey, draft.trim()); } catch { /* Storage is optional. */ }
    }}>
      <Input label="Featured city" value={draft} list="featured-city-options" maxLength={100} required
        placeholder={city || 'Enter city'} onChange={e => setDraft(e.target.value)} />
      <datalist id="featured-city-options">{Array.isArray(options.data?.cities) && options.data.cities.map(c =>
        <option key={c.name} value={c.name} />)}</datalist>
      <Button type="submit">Show spas</Button>
      <Button type="button" variant="secondary" disabled={locating} onClick={locate}>
        {locating ? 'Finding your city…' : 'Use my location'}
      </Button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {!city ? <p>Choose your city to see its featured spas.</p> :
      results.isError ? <p role="alert">Featured spas could not be loaded. <button className="underline" onClick={() => void results.refetch()}>Retry</button></p> :
      results.isPending ? <p role="status">Loading featured spas…</p> :
      results.data.length ? <div className="grid gap-6 md:grid-cols-3">{results.data.map(spa => <SpaCard key={spa.id} spa={spa} />)}</div> :
      <p role="status">No spas are featured in {city} yet.</p>}
  </section>;
}
