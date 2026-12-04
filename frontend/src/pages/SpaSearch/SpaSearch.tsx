import { useEffect } from 'react';
import { rememberSearch } from './lastSearch';
import CatalogueSearch from '../../components/spa/CatalogueSearch';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { searchSpasPage } from '../../api/spaApi';
import SpaCard from '../../components/spa/SpaCard';
import Button from '../../components/common/Button';
import { Spa } from '../../types/spa';

export const PAGE_SIZE = 24;

export function resultsSummary(shown: number, total: number) {
  return total === 1 ? '1 spa' : shown < total ? `Showing ${shown} of ${total} spas` : `${total} spas`;
}

const SpaSearch = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  // Old links may still carry source=google; only Nirvana's own, bookable spas are searched now.
  const filters = new URLSearchParams(params);
  filters.delete('source');
  const city = params.get('city')?.trim();
  const narrowed = ['spaName', 'serviceName', 'q', 'minRating', 'maxPrice', 'openNow'].some(key => params.get(key)?.trim());
  const queryParams = Object.fromEntries(filters);
  // "All spas" on a spa page comes back to this search.
  const remembered = filters.toString();
  useEffect(() => { rememberSearch(remembered); }, [remembered]);

  const results = useInfiniteQuery({
    queryKey: ['spas', queryParams],
    queryFn: ({ pageParam }) => searchSpasPage({ ...queryParams, page: pageParam, size: PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.page + 1 < last.totalPages ? last.page + 1 : undefined)
  });
  const spas = results.data?.pages.flatMap((p) => p.spas) ?? [];
  const total = results.data?.pages[0]?.total ?? 0;
  const where = results.data?.pages[0]?.location || city;
  const note = results.data?.pages[0]?.note;

  return (
    <div className="spa-listing mx-auto max-w-6xl px-4 py-10">
      <div className="search-panel browse-search-panel">
        <div className="search-heading">
          <div>
            <p className="spa-listing-eyebrow">Spas on Nirvana</p>
            <h1 className="text-3xl font-semibold text-primary-900 sm:text-4xl">Find your next spa</h1>
          </div>
        </div>
        <CatalogueSearch key={filters.toString()} params={filters} onSearch={setParams} instant
          onNearby={() => navigate('/discover', { state: { locate: true } })} />
      </div>

      <>
          {note && total > 0 && (
            <p className="mt-6 rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900">{note}</p>
          )}
          {total > 0 && (
            <div className="spa-results-bar">
              <p role="status" className="text-sm font-medium text-slate-600">
                {resultsSummary(spas.length, total)}{where && !note ? ` in ${where}` : ''}
              </p>
              <span aria-hidden="true" className="spa-results-rule" />
            </div>
          )}
          <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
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
            {!results.isLoading && !results.isError && spas.length === 0 && (
              <section className="listing-empty space-y-4">
                <p role="status" className="font-semibold">
                  {narrowed
                    ? `No listed spas${where ? ' in ' + where : ''} match your filters.`
                    : `No spas are listed on Nirvana${where ? ' in ' + where : ''} yet.`}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button as={Link} to="/discover" state={{ locate: true }}>Find spas near you</Button>
                  {(narrowed || city) && <Button as={Link} to="/spas" variant="secondary">Browse all spas</Button>}
                </div>
              </section>
            )}
            {spas.map((spa: Spa) => (
              <SpaCard spa={spa} key={spa.id} fromResults />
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
