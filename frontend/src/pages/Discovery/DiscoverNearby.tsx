import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { errorMessage } from '../../api/client';
import { searchSpasPage } from '../../api/spaApi';
import Button from '../../components/common/Button';
import CatalogueSearch from '../../components/spa/CatalogueSearch';
import SpaCard from '../../components/spa/SpaCard';
import type { Spa } from '../../types/spa';
import { locationProblem } from '../Home/NearbySpas';

export const DISCOVER_RADII_KM = [2, 5, 10, 25, 50];
export const DISCOVER_PAGE_SIZE = 12;

type Point = { latitude: number; longitude: number };
type Found = { spas: Spa[]; total: number; page: number; totalPages: number; radiusKm: number; at: Point };

/** One page of Nirvana's own spas around a point, nearest first. Google listings are never included. */
export const spasAround = (at: Point, radiusKm: number, page = 0, search = searchSpasPage) =>
  search({ sort: 'distance', centerLat: at.latitude, centerLon: at.longitude, radiusKm, page, size: DISCOVER_PAGE_SIZE });

/**
 * "Discover nearby": spas a guest can book, around their location. Only Nirvana's catalogue is searched,
 * since a spa that has not joined Nirvana cannot be booked.
 */
export default function DiscoverNearby({ search = searchSpasPage }: { search?: typeof searchSpasPage }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [radiusKm, setRadiusKm] = useState(10);
  // Coordinates and results stay in component memory only: never in storage, the URL or the query cache.
  const [found, setFound] = useState<Found>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useRef(0);

  const load = async (at: Point, radius: number, page: number) => {
    const mine = ++run.current;
    setBusy(true);
    setError('');
    try {
      const result = await spasAround(at, radius, page, search);
      if (mine !== run.current) return;
      setFound((prev) => ({
        ...result,
        radiusKm: radius,
        at,
        spas: page > 0 && prev ? [...prev.spas, ...result.spas] : result.spas
      }));
    } catch (e) {
      if (mine === run.current) setError(errorMessage(e));
    } finally {
      if (mine === run.current) setBusy(false);
    }
  };

  const locate = (radius = radiusKm) => {
    if (!navigator.geolocation) {
      setError('Location is unavailable in this browser. Search by city instead.');
      return;
    }
    const mine = ++run.current;
    setBusy(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (mine === run.current) void load({ latitude: coords.latitude, longitude: coords.longitude }, radius, 0);
      },
      (failure) => {
        if (mine !== run.current) return;
        setBusy(false);
        setError(locationProblem(failure.code));
      },
      { timeout: 10000, maximumAge: 5 * 60 * 1000, enableHighAccuracy: false }
    );
  };

  const changeRadius = (radius: number) => {
    setRadiusKm(radius);
    if (found) void load(found.at, radius, 0);
  };

  // "Spas near me" elsewhere on the site opens this page and asks for the location straight away.
  const askedOnArrival = useRef(false);
  useEffect(() => {
    if ((state as { locate?: boolean } | null)?.locate && !askedOnArrival.current) {
      askedOnArrival.current = true;
      locate();
    }
  }, [state]);

  const more = found && found.page + 1 < found.totalPages;

  return (
    <section className="mx-auto max-w-6xl space-y-6 p-6" aria-labelledby="discover-heading">
      <div>
        <p className="eyebrow">EXPLORE YOUR NEXT RESET</p>
        <h1 id="discover-heading" className="mt-3 text-3xl font-semibold">Discover spas around you</h1>
        <p className="mt-3 text-slate-600">
          Spas on Nirvana near you, nearest first. Every spa here can be booked online.
        </p>
      </div>

      <div className="search-panel">
        <CatalogueSearch onSearch={(filters) => navigate(`/spas?${filters}`)} onNearby={() => locate()} />
      </div>

      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <Button type="button" disabled={busy} onClick={() => locate()}>
            {busy ? 'Finding spas near you…' : found ? 'Update my location' : 'Show spas near me'}
          </Button>
          <label className="grid gap-1 text-sm">
            Within
            <select className="rounded-xl border p-3" value={radiusKm} disabled={busy}
              onChange={(e) => changeRadius(Number(e.target.value))}>
              {DISCOVER_RADII_KM.map((km) => <option key={km} value={km}>{km} km</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-slate-600">
          Your location is used only for this search and is not saved.
        </p>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">{error}</p>}

      {found && (
        <section aria-label="Spas near you" className="space-y-4">
          <p role="status" className="text-sm text-slate-600">
            {found.total === 0
              ? `No Nirvana spas within ${found.radiusKm} km of you yet.`
              : `${found.total === 1 ? '1 spa' : `${found.total} spas`} within ${found.radiusKm} km, nearest first.`}
          </p>
          {found.total === 0 && (
            <div className="flex flex-wrap gap-3">
              {found.radiusKm < DISCOVER_RADII_KM[DISCOVER_RADII_KM.length - 1] && (
                <Button type="button" variant="secondary" disabled={busy}
                  onClick={() => changeRadius(DISCOVER_RADII_KM.find((km) => km > found.radiusKm)!)}>
                  Look further
                </Button>
              )}
              <Button as={Link} to="/spas" variant="secondary">Browse all spas</Button>
            </div>
          )}
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {found.spas.map((spa) => <SpaCard key={spa.id} spa={spa} />)}
          </div>
          {more && (
            <div className="flex justify-center">
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void load(found.at, found.radiusKm, found.page + 1)}>
                {busy ? 'Loading more spas…' : 'Show more spas'}
              </Button>
            </div>
          )}
        </section>
      )}
    </section>
  );
}
