import { positionFor } from './searchLocation';
import { useEffect, useLayoutEffect } from 'react';
import { rememberSearch } from './lastSearch';
import { rememberCity } from '../Info/cityOffers';
import CatalogueSearch from '../../components/spa/CatalogueSearch';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { searchSpasPage } from '../../api/spaApi';
import SpaCard from '../../components/spa/SpaCard';
import Button from '../../components/common/Button';
import { trackSearch } from '../../telemetry';
import { Spa } from '../../types/spa';

export const PAGE_SIZE = 24;

export function resultsSummary(shown: number, total: number) {
  return total === 1 ? '1 spa' : shown < total ? `Showing ${shown} of ${total} spas` : `${total} spas`;
}

// A history entry records only its scroll position; the query cache retains the loaded pages.
const positions = new Map<string, number>();
const SpaSearch = () => {
  const [params, setParams] = useSearchParams();
  const entry = useLocation().key;
  const navigation = useNavigationType();
  // Old links may still carry source=google; only Nirvana's own, bookable spas are searched now.
  const filters = new URLSearchParams(params);
  filters.delete('source');
  const city = params.get('city')?.trim();
  const narrowed = ['near', 'term', 'centerLat', 'spaName', 'serviceName', 'q', 'minRating', 'maxPrice', 'openNow'].some(key => params.get(key)?.trim());
  const nearKey = filters.get('near') || '';
  const point = positionFor(nearKey);
  const missingPoint = !!nearKey && !point;
  const queryParams = Object.fromEntries(filters);
  delete queryParams.near;
  // "All spas" on a spa page comes back to this search.
  const remembered = filters.toString();
  useEffect(() => { rememberSearch(remembered); }, [remembered]);

  const results = useInfiniteQuery({
    queryKey: ['spas', queryParams, nearKey],
    queryFn: ({ pageParam }) => searchSpasPage({ ...queryParams, ...point, page: pageParam, size: PAGE_SIZE }),
    enabled: !missingPoint,
    staleTime: 60000,
    initialPageParam: 0,
    getNextPageParam: (last) => (last.page + 1 < last.totalPages ? last.page + 1 : undefined)
  });
  const spas = results.data?.pages.flatMap((p) => p.spas) ?? [];
  const total = results.data?.pages[0]?.total ?? 0;
  const where = results.data?.pages[0]?.location || city;
  const resolvedCity = results.data?.pages[0]?.city;
  useEffect(() => { if (city && resolvedCity) rememberCity(resolvedCity); }, [city, resolvedCity]);
  const note = results.data?.pages[0]?.note;

  const treatment = params.get('serviceName');
  const term = params.get('term') || params.get('spaName') || params.get('q');
  const nearby = !!nearKey || (params.has('centerLat') && params.has('centerLon'));
  const radius = Number(params.get('radiusKm'));
  const edit = (key: string, value?: string) => {
    const next = new URLSearchParams(filters);
    if (value) next.set(key,value); else next.delete(key);
    if (key === 'centerLat') {
      next.delete('near'); next.delete('centerLon'); next.delete('radiusKm');
      if (next.get('sort') === 'distance') next.delete('sort');
    }
    next.delete('page');
    setParams(next);
  };
  const chips = [
    ['city', city], ['serviceName', treatment], ['spaName', params.get('spaName')], ['term', params.get('term')],
    ['q',params.get('q')], ['openNow', params.get('openNow') === 'true' && 'Open now'],
    ['minRating', params.get('minRating') && params.get('minRating') + '★ and up'],
    ['maxPrice', params.get('maxPrice') && 'Up to ₹' + params.get('maxPrice')],
    ['centerLat', nearby && 'Within ' + radius + ' km']
  ].filter((pair): pair is [string,string] => !!pair[1]);
  useEffect(() => {
    if (remembered && results.isSuccess) {
      trackSearch('search_results', entry);
      if (!total) trackSearch('search_zero_results', entry);
    }
  }, [entry, remembered, results.isSuccess, total]);
  useLayoutEffect(() => {
    const y = positions.get(entry);
    if (navigation === 'POP' && results.isSuccess && y !== undefined) {
      positions.delete(entry);
      window.scrollTo({ top:y, behavior:'instant' });
    }
  }, [entry, navigation, results.isSuccess]);

  return (
    <div className="spa-listing mx-auto max-w-6xl px-4 py-4 md:py-10">
      <div className="search-panel browse-search-panel">
        <div className="search-heading">
          <h1>Where will you unwind?</h1>
        </div>
        <CatalogueSearch params={filters} onSearch={setParams} instant />
      </div>

      <>
          {chips.length > 0 && <div aria-label="Active search filters" className="mt-3 flex flex-wrap gap-2">
            {chips.map(([key,label]) => <button key={key} type="button" aria-label={'Remove ' + label}
              className="rounded-full border border-primary-100 bg-white px-3 py-1 text-sm text-primary-800" onClick={() => edit(key)}>
              {label} <span aria-hidden="true">×</span></button>)}</div>}
          {note && total > 0 && (
            <p className="mt-6 rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900">{note}</p>
          )}
          {total > 0 && (
            <div className="spa-results-bar">
              <h2 aria-live="polite" className="text-lg font-semibold text-primary-900">
                {resultsSummary(spas.length, total)}{treatment ? ' offering ' + treatment : term ? ' matching “' + term + '”' : ''}
                {nearby ? ' within ' + radius + ' km' : where && !note ? ' in ' + where : ''}
              </h2>
              <span aria-hidden="true" className="spa-results-rule" />
            </div>
          )}
          <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" onClickCapture={e => {
            if ((e.target as Element).closest('a[href^="/spas/"]')) {
              if (positions.size >= 30) positions.delete(positions.keys().next().value!);
              positions.set(entry, window.scrollY);
            }
          }}>
            {missingPoint && <p role="status">Choose Use my location again to restore this nearby search.</p>}
            {results.isError && <p role="alert">Unable to load spas. Check the connection and retry.</p>}
            {results.isLoading && (
              <>
                <p className="sr-only">Loading spas...</p>
                {[0, 1, 2].map((i) => (
                  <div key={i} aria-hidden="true" className="spa-card-skeleton">
                    <span className="spa-skeleton-photo" /><span className="spa-skeleton-line w-2/3" /><span className="spa-skeleton-line w-1/2" />
                  </div>
                ))}
              </>
            )}
            {!missingPoint && !results.isLoading && !results.isError && spas.length === 0 && (
              <section className="listing-empty space-y-4">
                <p role="status" className="font-semibold">
                  {nearby ? `No spas within ${radius} km match your filters.` : narrowed
                    ? `No listed spas${where ? ' in ' + where : ''} match your filters.`
                    : `No spas are listed on Nirvana${where ? ' in ' + where : ''} yet.`}
                </p>
                <div className="flex flex-wrap gap-3">
                  {params.get('openNow') === 'true' && <Button onClick={() => edit('openNow')}>Remove Open now</Button>}
                  {nearby && radius < 5 && <Button onClick={() => edit('radiusKm','5')}>Search within 5 km</Button>}
                  <Button as={Link} to="/discover" state={{ locate: true }}>Find spas near you</Button>
                  {(narrowed || city) && <Button as={Link} to="/spas" variant="secondary">Browse all spas</Button>}
                </div>
              </section>
            )}
            {spas.map((spa: Spa) => (
              <SpaCard spa={spa} key={spa.id} searchEntry={remembered ? entry : undefined} fromResults />
            ))}
          </div>
          {results.hasNextPage && (
            <div className="mt-8 flex justify-center">
              <Button variant="secondary" className="!rounded-full px-7" disabled={results.isFetchingNextPage} onClick={() => void results.fetchNextPage()}>
                {results.isFetchingNextPage ? 'Loading more spas…' : 'Show more spas'}
              </Button>
            </div>
          )}
          {results.isFetchNextPageError && (
            <p role="alert" className="mt-4 text-center">Couldn't load more spas. Try again.</p>
          )}
      </>
    </div>
  );
};

export default SpaSearch;
