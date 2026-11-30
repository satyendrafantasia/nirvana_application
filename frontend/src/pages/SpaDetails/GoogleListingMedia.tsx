import { type ReactNode, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import Button from '../../components/common/Button';
import { ReviewCards } from '../../components/spa/SpaProfile';
import type { GooglePlace } from '../Discovery/Discovery';
import { Attribution, SpaPhoto } from '../Discovery/PlaceMedia';
import { placeProfile } from '../Discovery/PlacePage';

function useGoogleListing(spaId: string, resource: 'google-photos' | 'google-reviews') {
  return useQuery({
    queryKey: [resource, spaId],
    queryFn: async ({ signal }) =>
      (await client.get<GooglePlace>('/api/spas/' + encodeURIComponent(spaId) + '/' + resource, { signal })).data,
    enabled: false,
    gcTime: 0,
    retry: false
  });
}

export function ListingCarousel({ spaId, name, cover }: { spaId: string; name: string; cover: ReactNode }) {
  const photos = useGoogleListing(spaId, 'google-photos');
  const [slide, setSlide] = useState(0);
  const [lastVisited, setLastVisited] = useState(0);
  const items = photos.data?.photos || [];

  async function next() {
    const listing = photos.data || (await photos.refetch({ cancelRefetch: false })).data;
    if (listing?.photos && slide < listing.photos.length) {
      setSlide(slide + 1);
      setLastVisited(last => Math.max(last, slide + 1));
    }
  }

  return (
    <div role="region" aria-label="Spa photos" aria-roledescription="carousel">
      <div hidden={slide !== 0}>{cover}</div>
      {photos.data && items.slice(0, lastVisited).map((photo, index) => (
        <div key={photo.name} hidden={slide !== index + 1}
          className="overflow-hidden rounded-2xl [&_figure_img]:h-72 [&_figure_img]:max-h-none [&_figure_img]:object-cover sm:[&_figure_img]:h-96">
          <SpaPhoto photo={photo} place={{ ...photos.data!, displayName: { text: name } }}
            imagePath={photoId => '/api/spas/' + encodeURIComponent(spaId) + '/google-photos/' + encodeURIComponent(photoId) + '/image'} />
        </div>
      ))}
      {slide > 0 && photos.data && <Attribution place={photos.data} />}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="secondary" disabled={!slide} onClick={() => setSlide(slide - 1)}>Previous photo</Button>
        <span className="text-sm" aria-live="polite">{photos.isFetching ? 'Loading photos…' : slide === 0 ? 'Cover photo' : (slide + 1) + ' / ' + (items.length + 1)}</span>
        <Button size="sm" variant="secondary" disabled={photos.isFetching || (!!photos.data && slide >= items.length)} onClick={() => void next()}>
          Next photo
        </Button>
      </div>
      {photos.isError && <p role="alert">Google photos could not be loaded. Select Next photo to try again.</p>}
      {photos.data && !items.length && <p role="status">No additional photos are available from Google.</p>}
    </div>
  );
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
