import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import { getSpaDetails } from '../../api/spaApi';
import type { GooglePlace, Photo } from '../../pages/Discovery/Discovery';
import { AuthorCredit } from '../../pages/Discovery/PlaceMedia';
import SpaPhoto from './SpaPhoto';

/** One photo in the carousel, and where it came from. */
export type Slide =
  | { kind: 'own'; key: string; src: string }
  | { kind: 'google'; key: string; src: string; stored: boolean; photo: Photo };

const googleImage = (spaId: string, photo: Photo) =>
  (client.defaults.baseURL || '') + '/api/spas/' + encodeURIComponent(spaId) + '/google-photos/' +
  encodeURIComponent(photo.name.split('/').pop() || '') + '/image';

/**
 * The photos in the order they are shown: the spa's own photos (cover first, without repeats),
 * then the Google photos, which the server answers from the ones collected into our own tables
 * and only asks Google Places for when none were collected.
 */
export function gallerySlides(spaId: string, cover: string | undefined, own: string[] | undefined, google: GooglePlace | undefined): Slide[] {
  const seen = new Set<string>();
  const slides: Slide[] = [];
  for (const src of [cover, ...(own || [])]) {
    if (!src || seen.has(src)) continue;
    seen.add(src);
    slides.push({ kind: 'own', key: 'own:' + src, src });
  }
  // A spa with no photo of its own still shows the placeholder cover first.
  if (!slides.length) slides.push({ kind: 'own', key: 'own:', src: '' });
  for (const photo of google?.photos || []) {
    slides.push({ kind: 'google', key: 'google:' + photo.name, src: googleImage(spaId, photo), stored: google?.source === 'stored', photo });
  }
  return slides;
}

/**
 * What the carousel may load at this point. Nothing is fetched until the guest touches the photos;
 * then the spa's own photos (one database read, shared with the spa page). Google is asked only
 * once the guest has swiped past every photo of the spa's own.
 */
export function carouselPlan({ current, reached, ownCount, ownKnown, googleLinked, googleDone, touched, swiped }: {
  current: number;
  /** The furthest slide the guest has reached. */
  reached: number;
  ownCount: number;
  /** False on a card until the spa's own photos have been read. */
  ownKnown: boolean;
  /** Undefined while unknown. */
  googleLinked?: boolean;
  googleDone: boolean;
  touched: boolean;
  swiped: boolean;
}) {
  const fetchOwn = !ownKnown && touched;
  const fetchGoogle = ownKnown && !!googleLinked && !googleDone && swiped && current >= ownCount;
  const moreToCome = !ownKnown || (!!googleLinked && !googleDone);
  return {
    fetchOwn,
    fetchGoogle,
    /** A "loading" slide after the known ones, so there is something to swipe to. */
    placeholder: moreToCome,
    /** Only the current and the next photo load (and the ones already seen). */
    loads: (index: number) => index <= Math.max(current, reached) + 1
  };
}

/** A press that moved this far, or scrolled the photos, was a swipe and must not open the spa. */
export const wasSwipe = (dx: number, dy: number, scrolled: number) => Math.hypot(dx, dy) > 10 || Math.abs(scrolled) > 4;

function Arrow({ dir, onClick, label, visible }: { dir: 'prev' | 'next'; onClick: () => void; label: string; visible?: boolean }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className={'absolute top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow ' +
        (visible ? '' : '[@media(hover:hover)]:opacity-0 transition-opacity focus-visible:!opacity-100 group-hover:!opacity-100 ') + (dir === 'prev' ? 'left-2' : 'right-2')}>
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
        <path d={dir === 'prev' ? 'M12.7 4.3a1 1 0 0 1 0 1.4L8.4 10l4.3 4.3a1 1 0 0 1-1.4 1.4l-5-5a1 1 0 0 1 0-1.4l5-5a1 1 0 0 1 1.4 0Z'
          : 'M7.3 15.7a1 1 0 0 1 0-1.4l4.3-4.3-4.3-4.3a1 1 0 0 1 1.4-1.4l5 5a1 1 0 0 1 0 1.4l-5 5a1 1 0 0 1-1.4 0Z'} />
      </svg>
    </button>
  );
}

function GoogleSlide({ slide, name, load, imageClass }: { slide: Extract<Slide, { kind: 'google' }>; name: string; load: boolean; imageClass: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="relative h-full w-full bg-primary-50">
      {load && !failed && (
        <img src={slide.src} alt={'Photo of ' + name} decoding="async" className={imageClass} onError={() => setFailed(true)} />
      )}
      {failed && <p className="flex h-full items-center justify-center text-sm text-slate-600">Photo unavailable</p>}
      <figcaption className="absolute inset-x-0 bottom-0 bg-white/90 px-2 py-1 text-xs text-slate-800">
        <span translate="no" className="mr-2 text-[#5e5e5e]">Google Maps</span>
        {slide.photo.authorAttributions?.map((author, index) => (
          <span className="mr-2" key={index}><AuthorCredit author={author} /></span>
        ))}
      </figcaption>
    </figure>
  );
}

/**
 * A spa's photos as a swipeable strip (CSS scroll snap), with a counter, and arrows where there is
 * a mouse or touch screen. Live Google images load as the guest reaches each slide.
 */
export default function SpaPhotoCarousel({ spaId, name, cover, images, googleLinked, href, linkState, sizes, imageClass = 'h-full w-full object-cover', className = 'h-52', eager = false, arrowsVisible = false }: {
  spaId: string;
  name: string;
  cover?: string;
  /** The spa's own photos when already known (the spa page); a card reads them when touched. */
  images?: string[];
  googleLinked?: boolean;
  /** Where a tap on a photo leads (cards). */
  href?: string;
  linkState?: unknown;
  sizes?: string;
  imageClass?: string;
  /** Height and shape of the frame. */
  className?: string;
  /** The first photo is the page's main image: don't lazy-load it. */
  eager?: boolean;
  /** Show the arrows without hovering (the spa page). */
  arrowsVisible?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; scroll: number } | null>(null);
  const swipedThisPress = useRef(false);
  const [current, setCurrent] = useState(0);
  const [reached, setReached] = useState(0);
  const [touched, setTouched] = useState(false);
  const [swiped, setSwiped] = useState(false);

  const ownGiven = images !== undefined;
  const details = useQuery({
    queryKey: ['spa', spaId],
    queryFn: () => getSpaDetails(spaId),
    enabled: false,
    staleTime: 60_000
  });
  const ownKnown = ownGiven || !!details.data || details.isError;
  const own = ownGiven ? images : details.data?.images;
  const linked = googleLinked ?? (ownGiven ? false : details.data?.googleListingLinked);

  const google = useQuery({
    queryKey: ['google-photos', spaId],
    queryFn: async ({ signal }) =>
      (await client.get<GooglePlace>('/api/spas/' + encodeURIComponent(spaId) + '/google-photos', { signal })).data,
    enabled: false,
    gcTime: 0,
    retry: false
  });

  const slides = gallerySlides(spaId, cover, own, google.data);
  const ownCount = slides.filter(s => s.kind === 'own').length;
  const plan = carouselPlan({
    current, reached, ownCount, ownKnown, googleLinked: linked,
    googleDone: !!google.data, touched: touched || swiped, swiped
  });
  const total = slides.length + (plan.placeholder ? 1 : 0);

  useEffect(() => {
    if (plan.fetchOwn && !details.isFetching) void details.refetch();
  }, [plan.fetchOwn]);
  useEffect(() => {
    if (plan.fetchGoogle && !google.isFetching && !google.isError) void google.refetch();
  }, [plan.fetchGoogle]);
  // Nothing more came: step back from the loading slide onto the last photo.
  useEffect(() => {
    if (current >= total) go(total - 1, 'auto');
  }, [current, total]);

  function go(index: number, behavior: ScrollBehavior = 'smooth') {
    const el = track.current;
    if (!el) return;
    el.scrollTo?.({ left: index * el.clientWidth, behavior });
  }
  function step(by: number) {
    setTouched(true);
    setSwiped(true);
    go(Math.max(0, Math.min(total - 1, current + by)));
  }
  function onScroll() {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    const index = Math.round(el.scrollLeft / el.clientWidth);
    if (index !== current) {
      setCurrent(index);
      setReached(r => Math.max(r, index));
    }
    if (el.scrollLeft > 4 && touched) setSwiped(true);
  }
  function onPointerDown(e: PointerEvent) {
    setTouched(true);
    press.current = { x: e.clientX, y: e.clientY, scroll: track.current?.scrollLeft || 0 };
    swipedThisPress.current = false;
  }
  function onPointerMove(e: PointerEvent) {
    const start = press.current;
    if (start && wasSwipe(e.clientX - start.x, e.clientY - start.y, (track.current?.scrollLeft || 0) - start.scroll)) swipedThisPress.current = true;
  }
  // A swipe that ends over the photo must not follow its link.
  function onClickCapture(e: MouseEvent) {
    const start = press.current;
    const scrolled = (track.current?.scrollLeft || 0) - (start?.scroll || 0);
    if (swipedThisPress.current || (start && wasSwipe(e.clientX - start.x, e.clientY - start.y, scrolled))) {
      e.preventDefault();
      e.stopPropagation();
    }
    press.current = null;
    swipedThisPress.current = false;
  }

  const shown = Math.min(current, total - 1);
  const counter = total > 1 && (slides.length > 1 || touched) ? (
    <span aria-live="polite" className="pointer-events-none absolute right-2 top-2 z-10 rounded-full bg-slate-900/60 px-2 py-0.5 text-xs font-medium text-white">
      {Math.min(shown + 1, slides.length)} / {slides.length}{plan.placeholder ? '+' : ''}
    </span>
  ) : null;
  const dots = total > 1 && total <= 6 ? (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center gap-1.5">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={'h-1.5 w-1.5 rounded-full ' + (i === shown ? 'bg-white' : 'bg-white/50') + (i >= slides.length ? ' ring-1 ring-white/70 bg-transparent' : '')} />
      ))}
    </div>
  ) : null;

  return (
    <div role="region" aria-roledescription="carousel" aria-label={'Photos of ' + name} className={'group relative overflow-hidden ' + className}>
      <div ref={track} data-testid="photo-track" onScroll={onScroll} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onClickCapture={onClickCapture} onTouchStart={() => setTouched(true)}
        onWheel={e => { if (e.deltaX || e.shiftKey) setTouched(true); }}
        onKeyDown={e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') setTouched(true); }}
        className="flex h-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {slides.map((slide, index) => {
          const load = slide.kind === 'google' && !slide.stored
            ? swiped && index <= Math.max(current, reached)
            : plan.loads(index);
          const photo = slide.kind === 'own'
            ? (load
              ? <SpaPhoto src={slide.src || undefined} sizes={sizes} loading={index === 0 && !eager ? 'lazy' : undefined} decoding="async"
                  width={800} height={480} alt={slide.src ? name : ''} className={imageClass} draggable={false} referrerPolicy="no-referrer" />
              : <div className="h-full w-full bg-primary-50" />)
            : <GoogleSlide slide={slide} name={name} load={load} imageClass={imageClass} />;
          return (
            <div key={slide.key} className="h-full w-full shrink-0 snap-start snap-always" aria-roledescription="slide"
              aria-label={(index + 1) + ' of ' + slides.length} data-slide={slide.kind}>
              {href ? <Link to={href} state={linkState} tabIndex={-1} aria-hidden="true" draggable={false} className="block h-full">{photo}</Link> : photo}
            </div>
          );
        })}
        {plan.placeholder && (
          <div className="flex h-full w-full shrink-0 snap-start snap-always items-center justify-center bg-primary-50 text-sm text-slate-600" data-slide="loading">
            {google.isError && !google.isFetching ? (
              <div className="space-y-2 text-center">
                <p role="alert">Google photos could not be loaded.</p>
                <button type="button" className="rounded-lg border border-primary-300 px-3 py-2 font-medium"
                  onClick={() => void google.refetch()}>Retry photos</button>
              </div>
            ) : 'Loading more photos…'}
          </div>
        )}
      </div>
      {total > 1 && shown > 0 && <Arrow dir="prev" visible={arrowsVisible} label="Previous photo" onClick={() => step(-1)} />}
      {total > 1 && shown < total - 1 && <Arrow dir="next" visible={arrowsVisible} label="Next photo" onClick={() => step(1)} />}
      {counter}
      {dots}
    </div>
  );
}
