import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import Button from '../../components/common/Button';
import { ReviewCards } from '../../components/spa/SpaProfile';
import type { GooglePlace } from '../Discovery/Discovery';
import { Attribution } from '../Discovery/PlaceMedia';
import { placeProfile } from '../Discovery/PlacePage';

function useGoogleListing(spaId: string, resource: 'google-reviews') {
  return useQuery({
    queryKey: [resource, spaId],
    queryFn: async ({ signal }) =>
      (await client.get<GooglePlace>('/api/spas/' + encodeURIComponent(spaId) + '/' + resource, { signal })).data,
    enabled: false,
    gcTime: 0,
    retry: false
  });
}

export function GoogleListingReviews({ spaId }: { spaId: string }) {
  const reviews = useGoogleListing(spaId, 'google-reviews');
  return (
    <div className="mt-5 space-y-3 border-t border-primary-100 pt-5">
      <h3>Google reviews</h3>
      {reviews.data ? (
        <>
          <Attribution place={reviews.data} />
          {reviews.data.reviews?.length ? (
            <>
              <p className="text-sm text-slate-600">{reviews.data.source === 'stored' ? 'Newest first' : 'Sorted by relevance'}</p>
              <ReviewCards reviews={placeProfile(reviews.data).reviews} />
            </>
          ) : <p>No reviews are available from Google for this spa.</p>}
        </>
      ) : (
        <>
          <Button variant="secondary" disabled={reviews.isFetching} onClick={() => void reviews.refetch()}>
            {reviews.isFetching ? 'Loading Google reviews…' : 'Load Google reviews'}
          </Button>
          {reviews.isError && <p role="alert">Google reviews could not be loaded. Please try again.</p>}
        </>
      )}
    </div>
  );
}
