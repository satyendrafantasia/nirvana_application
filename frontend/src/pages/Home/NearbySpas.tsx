import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../../api/client';
import { searchSpas } from '../../api/spaApi';
import Button from '../../components/common/Button';
import SpaCard from '../../components/spa/SpaCard';
import { displayCity } from '../Info/cityOffers';
import type { Spa } from '../../types/spa';

/** How far to look, in km: the first circle with a bookable spa in it wins. */
export const NEARBY_RADII_KM = [5, 15, 40];
export const NEARBY_LIMIT = 6;
const WIDEST = NEARBY_RADII_KM[NEARBY_RADII_KM.length - 1];

/** Why the browser would not give a position, in words the visitor can act on. */
export const locationProblem = (code?: number) =>
  code === 1
    ? 'Location permission is blocked. Allow it for this site in your browser, or search by city instead.'
    : code === 3
      ? 'Finding your location took too long. Try again, or search by city instead.'
      : 'Your location is unavailable right now. Try again, or search by city instead.';

/**
 * The nearest spas a guest can book: Nirvana's own catalogue, nearest first, looking 5 km out and
 * then wider until a circle has some. Spas from Google Maps are not shown here, as they cannot be booked.
 */
export async function nearestSpas(latitude: number, longitude: number, search = searchSpas) {
  for (const radiusKm of NEARBY_RADII_KM) {
    const spas = await search({ sort: 'distance', centerLat: latitude, centerLon: longitude, radiusKm, size: NEARBY_LIMIT });
    if (spas.length) return { spas, radiusKm };
  }
  return { spas: [] as Spa[], radiusKm: WIDEST };
}

/** A single listing or a result set crossing city limits cannot corroborate the visitor's city. */
export function commonNearbyCity(spas: Spa[]) {
  if (spas.length < 2) return '';
  const city = displayCity(spas[0].city);
  return city && spas.every(spa => displayCity(spa.city).toLowerCase() === city.toLowerCase()) ? city : '';
}

/** Spas near the visitor on the home page. `ask` goes up each time the search panel's "Spas near me" is pressed. */
export default function NearbySpas({ ask = 0, onCityChange }: { ask?: number; onCityChange?: (city: string) => void }) {
  // Results and coordinates stay in component memory only: never in storage, the URL or the query cache.
  const [found, setFound] = useState<{ spas: Spa[]; radiusKm: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useRef(0);
  const section = useRef<HTMLElement>(null);

  useEffect(() => { onCityChange?.(found ? commonNearbyCity(found.spas) : ''); }, [found, onCityChange]);

  const locate = () => {
    const mine = ++run.current;
    setFound(undefined);
    if (!navigator.geolocation) {
      setBusy(false);
      setError('Location is unavailable in this browser. Search by city instead.');
      return;
    }
    setBusy(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const result = await nearestSpas(coords.latitude, coords.longitude);
          if (mine === run.current) setFound(result);
        } catch (e) {
          if (mine === run.current) setError(errorMessage(e));
        } finally {
          if (mine === run.current) setBusy(false);
        }
      },
      (failure) => {
        if (mine !== run.current) return;
        setBusy(false);
        setError(locationProblem(failure.code));
      },
      { timeout: 10000, maximumAge: 5 * 60 * 1000, enableHighAccuracy: false }
    );
  };

  useEffect(() => {
    let active = true;
    // Only look without asking when the visitor has already allowed location for this site.
    navigator.permissions?.query({ name: 'geolocation' })
      .then((permission) => { if (active && permission.state === 'granted') locate(); })
      .catch(() => { /* The button below still works. */ });
    return () => {
      active = false;
      run.current++;
    };
  }, []);

  useEffect(() => {
    if (!ask) return;
    section.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    locate();
  }, [ask]);

  const widened = found && found.spas.length > 0 && found.radiusKm > NEARBY_RADII_KM[0];

  return (
    <section ref={section} id="nearby" className="nearby-spas" aria-labelledby="nearby-heading">
      <div className="nearby-heading">
        <div>
          <p className="eyebrow">
            <span /> CLOSE TO YOU
          </p>
          <h2 id="nearby-heading">Spas near you</h2>
        </div>
        {found && (
          <Link to="/spas" className="text-sm font-semibold text-primary-600">
            Browse all spas
          </Link>
        )}
      </div>
      {!found && (
        <div className="listing-empty space-y-3 text-sm text-slate-600">
          <p>
            See the nearest spas you can book on Nirvana. Your location is used only for this search
            and is not saved.
          </p>
          <Button type="button" disabled={busy} onClick={locate}>
            {busy ? 'Finding spas near you…' : 'Show spas near me'}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {error}
        </p>
      )}
      {found?.spas.length === 0 && (
        <p className="listing-empty text-sm text-slate-500">
          No Nirvana spas within {WIDEST} km of you yet.{' '}
          <Link className="underline" to="/spas">
            Browse all spas
          </Link>
        </p>
      )}
      {!!found?.spas.length && (
        <>
          <p className="text-sm text-slate-600">
            {widened
              ? `No spas within ${NEARBY_RADII_KM[0]} km yet, so here are the nearest within ${found.radiusKm} km.`
              : `Nearest first, within ${found.radiusKm} km. All can be booked on Nirvana.`}
          </p>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {found.spas.map((spa) => (
              <SpaCard key={spa.id} spa={spa} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
