import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import Button from '../../components/common/Button';
import { ReviewCards } from '../../components/spa/SpaProfile';
import type { GooglePlace } from '../Discovery/Discovery';
import { Attribution } from '../Discovery/PlaceMedia';
import { PlaceGallery, placeProfile } from '../Discovery/PlacePage';

export default function GoogleListingMedia({ spaId, name }: { spaId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const path = '/api/spas/' + encodeURIComponent(spaId) + '/google-photos';
  const media = useQuery({
    queryKey: ['spa-google-photos-and-reviews', spaId],
    queryFn: async ({ signal }) =>
      (await client.get<GooglePlace>(path, { params: { includeReviews: true }, signal })).data,
    enabled: false,
    gcTime: 0,
    retry: false
  });

  function toggle() {
    if (!open && !media.data && !media.isFetching) void media.refetch();
    setOpen(!open);
  }

  return (
    <section className="space-y-4" aria-label="Google photos and reviews">
      <Button variant="secondary" aria-controls="google-listing-media" aria-expanded={open} onClick={toggle}>
        {open ? 'Hide Google photos and reviews' : 'View more photos and reviews from Google'}
      </Button>
      <div id="google-listing-media" hidden={!open}>
        {media.isFetching && <p role="status">Loading Google photos and reviews…</p>}
        {media.isError && !media.isFetching && (
          <p role="alert">
            Google photos and reviews could not be loaded.{' '}
            <Button size="sm" variant="secondary" onClick={() => void media.refetch()}>Try again</Button>
          </p>
        )}
        {media.data && (
          <div className="spa-section space-y-4">
            <Attribution place={media.data} />
            <h2>Photos from Google Maps</h2>
            {media.data.photos?.length ? (
              <PlaceGallery place={{ ...media.data, displayName: { text: name } }}
                imagePath={photoId => path + '/' + encodeURIComponent(photoId) + '/image'} />
            ) : <p>Google Maps returned no photos for this spa.</p>}
            <h2>Google reviews</h2>
            {media.data.reviews?.length ? (
              <>
                <p className="text-sm text-slate-600">Sorted by relevance</p>
                <ReviewCards reviews={placeProfile(media.data).reviews} />
              </>
            ) : <p>Google Maps returned no reviews for this spa.</p>}
          </div>
        )}
      </div>
    </section>
  );
}
