import { useEffect, useRef, useState, type PointerEvent } from 'react';
import Button from '../common/Button';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import type { GooglePlace } from '../../pages/Discovery/Discovery';
import { AuthorCredit } from '../../pages/Discovery/PlaceMedia';
import SpaPhoto from './SpaPhoto';
import { gallerySlides, type Slide } from './SpaPhotoCarousel';

/** How many photos the mosaic shows before "+N more". */
export const MOSAIC_SIZE = 5;

/** The gallery's photos: the spa's own first, then Google's, without the empty placeholder slide. */
export function galleryPhotos(spaId: string, cover: string | undefined, own: string[] | undefined, google: GooglePlace | undefined) {
  return gallerySlides(spaId, cover, own, google).filter((s) => s.src);
}

function Credit({ slide }: { slide: Slide }) {
  if (slide.kind !== 'google') return null;
  return (
    <span className="spa-gallery-credit">
      <span translate="no">Google Maps</span>
      {slide.photo.authorAttributions?.map((author, i) => (
        <span key={i}> · <AuthorCredit author={author} /></span>
      ))}
    </span>
  );
}

function GalleryImage({ slide, name, sizes, className }: { slide: Slide; name: string; sizes: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (slide.kind === 'own') return <SpaPhoto src={slide.src} alt={'Photo of ' + name} sizes={sizes} loading="lazy" decoding="async" className={className} />;
  return failed ? (
    <span className="spa-gallery-missing">Photo unavailable</span>
  ) : (
    <img src={slide.src} alt={'Photo of ' + name} loading="lazy" decoding="async" className={className} onError={() => setFailed(true)} />
  );
}

/** Full-screen viewer: arrows, keyboard, swipe, a counter, and the photographer's credit. */
function Lightbox({ photos, name, start, onClose }: { photos: Slide[]; name: string; start: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const press = useRef<number>();
  const go = (by: number) => setIndex((i) => (i + by + photos.length) % photos.length);
  useEffect(() => {
    const d = dialog.current;
    d?.showModal?.();
    return () => d?.close?.();
  }, []);
  const slide = photos[index];
  return (
    <dialog
      ref={dialog}
      className="spa-lightbox"
      aria-label={`Photos of ${name}`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="spa-lightbox-bar">
        <p aria-live="polite">{index + 1} / {photos.length}</p>
        <button type="button" onClick={onClose} className="spa-lightbox-close">Close <span aria-hidden="true">✕</span></button>
      </div>
      <figure
        className="spa-lightbox-stage"
        onPointerDown={(e: PointerEvent) => { press.current = e.clientX; }}
        onPointerUp={(e: PointerEvent) => {
          const from = press.current;
          press.current = undefined;
          if (from !== undefined && Math.abs(e.clientX - from) > 50) go(e.clientX < from ? 1 : -1);
        }}
      >
        <GalleryImage key={slide.key} slide={slide} name={name} sizes="100vw" />
        <figcaption><Credit slide={slide} /></figcaption>
      </figure>
      {photos.length > 1 && (
        <>
          <button type="button" className="spa-lightbox-nav" data-side="prev" onClick={() => go(-1)} aria-label="Previous photo">‹</button>
          <button type="button" className="spa-lightbox-nav" data-side="next" onClick={() => go(1)} aria-label="Next photo">›</button>
        </>
      )}
    </dialog>
  );
}

/**
 * A mosaic of the spa's photos with a full-screen viewer. The spa's own photos come from its page.
 * Google photos are never fetched on their own: they show once the guest asks for them here or in
 * the photo carousel above (the two share one query), and the server answers from the ones
 * collected into Nirvana's own tables before asking Google Places.
 */
export default function SpaGallery({ spaId, name, cover, images, googleLinked }: {
  spaId: string;
  name: string;
  cover?: string;
  images?: string[];
  googleLinked: boolean;
}) {
  const [open, setOpen] = useState<number>();
  // Each Google photo is paid for when it loads, so the gallery shows them only once the guest asks here,
  // even when the carousel has already fetched the list.
  const [asked, setAsked] = useState(false);
  // Same query as the carousel, which also only fetches when the guest asks.
  const google = useQuery({
    queryKey: ['google-photos', spaId],
    queryFn: async ({ signal }) =>
      (await client.get<GooglePlace>('/api/spas/' + encodeURIComponent(spaId) + '/google-photos', { signal })).data,
    enabled: false,
    retry: false
  });
  const photos = galleryPhotos(spaId, cover, images, asked ? google.data : undefined);
  const shown = photos.slice(0, MOSAIC_SIZE);
  const more = photos.length - shown.length;
  const canAskGoogle = googleLinked && !(asked && google.data);

  return (
    <div>
      <div className="spa-gallery-intro">
        <p>
          A look inside {name}
          {photos.length > 0 && <span> · {photos.length} {photos.length === 1 ? 'photo' : 'photos'}</span>}
        </p>
        {photos.length > 1 && (
          <button type="button" className="spa-gallery-all" onClick={() => setOpen(0)}>
            View full gallery <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
      {photos.length === 0 && !googleLinked && (
        <p className="listing-empty text-sm text-slate-600">This spa has not added photos yet.</p>
      )}
      {photos.length > 0 && (
        <ul className="spa-gallery" data-count={shown.length}>
          {shown.map((slide, i) => (
            <li key={slide.key}>
              <button type="button" onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1} of ${photos.length}`}>
                <GalleryImage slide={slide} name={name} sizes={i === 0 ? '(min-width:768px) 380px, 100vw' : '(min-width:768px) 560px, 50vw'} />
                {i === shown.length - 1 && more > 0
                  ? <span className="spa-gallery-more">+{more} more</span>
                  : <span className="spa-gallery-view" aria-hidden="true">View</span>}
              </button>
              <Credit slide={slide} />
            </li>
          ))}
        </ul>
      )}
      {canAskGoogle && (
        <div className="spa-gallery-google">
          <Button variant="secondary" size="sm" disabled={google.isFetching} onClick={() => { setAsked(true); if (!google.data) void google.refetch(); }}>
            {google.isFetching ? 'Loading photos…' : photos.length ? 'Show more photos from Google' : 'Show photos from Google'}
          </Button>
          {asked && google.isError && <p role="alert">Photos could not be loaded. Please try again.</p>}
        </div>
      )}
      {open !== undefined && photos.length > 0 && (
        <Lightbox photos={photos} name={name} start={Math.min(open, photos.length - 1)} onClose={() => setOpen(undefined)} />
      )}
    </div>
  );
}
