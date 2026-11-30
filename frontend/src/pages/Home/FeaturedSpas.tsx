import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import client from '../../api/client';
import { getAccount } from '../../api/accountApi';
import { searchSpas } from '../../api/spaApi';
import SpaCard from '../../components/spa/SpaCard';

function useDetectedCity() {
  const [city, setCity] = useState('');
  useEffect(() => {
    let active = true;
    let permission: PermissionStatus | undefined;
    let lookup: AbortController | undefined;

    function syncLocation() {
      lookup?.abort();
      if (permission?.state !== 'granted') {
        setCity('');
        return;
      }
      const request = new AbortController();
      lookup = request;
      navigator.geolocation.getCurrentPosition(async ({ coords }) => {
        if (request.signal.aborted || coords.accuracy > 3000) return;
        try {
          const { data } = await client.post<{ city: string | null }>(
            '/api/public/discovery/catalogue-city',
            { latitude: coords.latitude, longitude: coords.longitude },
            { signal: request.signal }
          );
          if (!request.signal.aborted) setCity(data.city?.trim() || '');
        } catch { /* The account city or the general selection is already on screen. */ }
      }, () => {}, { maximumAge: 60000, timeout: 8000 });
    }

    if (navigator.geolocation && navigator.permissions) {
      void navigator.permissions.query({ name: 'geolocation' }).then(status => {
        if (!active) return;
        permission = status;
        status.addEventListener?.('change', syncLocation);
        syncLocation();
      }).catch(() => {});
    }
    return () => {
      active = false;
      lookup?.abort();
      permission?.removeEventListener?.('change', syncLocation);
    };
  }, []);
  return city;
}

async function homepageSpas(city: string) {
  // The catalogue orders featured listings first, so even a city with a single pick
  // shows only that pick. Ordinary listings are used only if there are no picks.
  let scope = city;
  let spas = await searchSpas({ city: scope || undefined, sort: 'featured', size: 6 });
  if (scope && !spas.length) {
    scope = '';
    spas = await searchSpas({ sort: 'featured', size: 6 });
  }
  const featured = spas.filter(spa => spa.featured);
  return { scope, featured: featured.length > 0, spas: featured.length ? featured : spas };
}

export default function FeaturedSpas({ userId }: { userId?: string }) {
  const detected = useDetectedCity();
  const account = useQuery({ queryKey: ['featured-home-city', userId], enabled: !!userId,
    queryFn: async () => (await getAccount()).homeCity?.trim() || '' });
  const city = detected || account.data || '';
  const results = useQuery({ queryKey: ['featured-spas', city], queryFn: () => homepageSpas(city),
    placeholderData: keepPreviousData, staleTime: 60000 });
  const picks = results.data;
  const scope = picks?.scope;
  const title = picks?.featured === false ? 'Explore spas' : 'Featured spas';

  return <section className="mt-12 space-y-5" aria-labelledby="featured-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="featured-heading" className="text-2xl font-semibold">
        {title}{scope ? ` in ${scope}` : picks ? ' across India' : ''}
      </h2>
      <Link className="font-semibold underline" to={scope ? '/spas?' + new URLSearchParams({ city: scope }) : '/spas'}>
        {scope ? `Browse all spas in ${scope}` : 'Browse all spas'}
      </Link>
    </div>
    {picks?.spas.length ? <div className="grid gap-6 md:grid-cols-3">{picks.spas.map(spa => <SpaCard key={spa.id} spa={spa} />)}</div> :
      results.isError ? <p role="alert">Spa listings could not be loaded. <button className="underline" onClick={() => void results.refetch()}>Retry</button></p> :
      results.isPending ? <p role="status">Loading spas…</p> : <p>No spas are listed yet.</p>}
  </section>;
}
