import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import { Link } from 'react-router-dom';
import { Spa } from '../../types/spa';
import RatingBadge from './RatingBadge';
import Button from '../common/Button';
import SpaPhotoCarousel from './SpaPhotoCarousel';

interface SpaCardProps {
  spa: Spa;
  /** Off where the card only identifies the spa, e.g. while choosing one to book. */
  showAction?: boolean;
  /** On the results list: the spa page then offers "Back to results". */
  fromResults?: boolean;
  searchEntry?: string;
}

/** "Sector Alpha II · Greater Noida": the area guests recognise, then the city. */
export const locationLine = (area?: string, city?: string, distanceKm?: number) => {
  const a = area?.trim(), c = city?.trim();
  if (distanceKm != null) return [a || c, `${distanceKm.toFixed(1)} km`].filter(Boolean).join(' · ');
  if (a && c && a.toLowerCase() !== c.toLowerCase()) return `${a} · ${c}`;
  return a || c || '';
};

/** The button a spa's booking mode calls for. */
export const bookLabel = (mode?: Spa['bookingMode']) =>
  mode === 'ENQUIRY' ? 'Enquire' : mode === 'REQUEST' ? 'Request to book' : 'Book now';

const inr = (cents: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(cents / 100);

function Pin() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-primary-500" fill="currentColor">
      <path fillRule="evenodd" d="M10 18s6-5.2 6-10A6 6 0 1 0 4 8c0 4.8 6 10 6 10Zm0-7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" clipRule="evenodd" />
    </svg>
  );
}

export function SpaCardLayout({ cover, coverLinked = true, name, href, linkState, location, address, rating, count, ratingSource, offerLabel, children }: {
  offerLabel?: string;
  cover: React.ReactNode;
  /** False when the cover carries its own links (the photo carousel). */
  coverLinked?: boolean;
  name: string;
  /** Where the name and photo lead. */
  href?: string;
  /** History state for those links. */
  linkState?: unknown;
  /** A short location line; without it the address is shown on one line. */
  location?: string;
  address?: string;
  rating?: number;
  ratingSource?: 'Nirvana' | 'Google';
  count?: number;
  children: React.ReactNode;
}) {
  const line = location || address;
  return (
    <article className={`spa-card flex min-w-0 flex-col${offerLabel ? ' spa-card-offer' : ''}`}>
      <div className="spa-card-cover">
        {href && coverLinked ? <Link to={href} state={linkState} tabIndex={-1} aria-hidden="true" className="block h-full">{cover}</Link> : cover}
        {offerLabel && <span className="spa-offer-ribbon">{offerLabel}</span>}
        {rating != null && <div className="spa-card-rating"><RatingBadge rating={rating} count={count} source={ratingSource} /></div>}
      </div>
      <div className="flex flex-1 flex-col gap-3 px-5 pb-5 pt-4">
        <div className="min-w-0">
          <h3 className="text-xl font-semibold leading-snug text-primary-900">
            {href ? <Link to={href} state={linkState} className="spa-card-title">{name}</Link> : name}
          </h3>
          {line && (
            <p className="mt-1.5 flex items-start gap-1.5 text-sm text-slate-500">
              <Pin />
              <span className="line-clamp-1">{line}</span>
            </p>
          )}
        </div>
        {children}
      </div>
    </article>
  );
}

function NextAppointment({ spa, service }: {spa: string; service: number}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!anchor.current || !window.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(anchor.current.closest('article') ?? anchor.current);
    return () => observer.disconnect();
  }, []);
  const time = useQuery({
    queryKey: ['next-appointment', spa, service], enabled: visible, retry: false,
    staleTime: 60_000, refetchInterval: visible ? 5 * 60_000 : false,
    queryFn: async ({ signal }) => (await client.get<{start: string | null; timezone: string; guests: number}>(
      `/api/spas/${spa}/services/${service}/slots/next`, { signal })).data
  });
  const next = time.data?.start ? new Date(time.data.start) : null;
  return <div ref={anchor} className="mt-1 min-h-5 text-sm font-medium text-primary-800">
    {time.isError ? <button type="button" className="underline" onClick={() => void time.refetch()}>Times unavailable · Retry</button>
      : !time.data ? 'Checking availability…'
      : next && next.getTime() > Date.now() ? <>Next available · <time dateTime={time.data.start!}>{new Intl.DateTimeFormat('en-IN', {
        timeZone: time.data.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
      }).format(next)}</time>{time.data.guests > 1 && ` · ${time.data.guests} guests`}</>
      : next ? <button type="button" className="underline" onClick={() => void time.refetch()}>Refresh times</button>
      : 'No slots in the booking window'}
  </div>;
}
const SpaCard = ({ spa, showAction = true, fromResults = false, searchEntry }: SpaCardProps) => {
  const page = `/spas/${spa.id}`;
  const offer = fromResults ? spa.bookingOffer : undefined;
  const formatPrice = (cents: number) => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: offer?.currency || 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2
  }).format(cents / 100);
  const match = spa.matchedTreatment || spa.menuTreatment;
  const nativeRating = (spa.reviewCount ?? 0) > 0 && (spa.rating ?? 0) > 0;
  const rating = nativeRating ? spa.rating : spa.googleRating?.stars;
  const count = nativeRating ? spa.reviewCount : spa.googleRating?.count;
  const state = fromResults ? { fromResults: true, searchEntry } : undefined;
  return (
    // No reviews yet: show no stars rather than "0.0".
    <SpaCardLayout offerLabel={offer ? `Save ${formatPrice(offer.savingCents)}` : undefined} name={spa.name} href={page} linkState={state} location={locationLine(spa.area, spa.city, spa.distanceKm) || spa.address}
      rating={count && count > 0 ? rating : undefined} count={count} ratingSource={nativeRating ? 'Nirvana' : 'Google'} coverLinked={false}
      // Swipe for more photos; they load only as the guest swipes.
      cover={<SpaPhotoCarousel spaId={spa.id} name={spa.name} cover={spa.coverImage} href={page} linkState={state} className="h-full"
          sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 400px" />}>
        {spa.categories?.length ? (
          <div className="flex flex-wrap gap-2 text-xs text-slate-600">
            {spa.categories?.map((category) => (
              <span key={category} className="spa-card-tag">
                {category}
              </span>
            ))}
          </div>
        ) : null}
        {offer && <div className="spa-offer-treatment">
          <p className="font-semibold">{offer.treatment}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
            <span>{offer.minutes} min</span><span aria-hidden="true">·</span>
            <strong className="text-lg"><span className="sr-only">Offer price </span>{formatPrice(offer.priceCents - offer.savingCents)}</strong>
            <del><span className="sr-only">Regular price </span>{formatPrice(offer.priceCents)}</del>
          </p>
          {showAction && spa.bookingMode === 'INSTANT' && <NextAppointment spa={spa.id} service={offer.serviceId} />}
        </div>}
        {!offer && match && <div className="rounded-xl bg-primary-50 px-3 py-2">
          <p className="font-semibold text-primary-900">{match.name}</p>
          <p className="text-sm text-primary-800">{match.durationMinutes} min · {new Intl.NumberFormat('en-IN',
            {style:'currency', currency:match.currency, maximumFractionDigits:2}).format(match.priceCents / 100)}</p>
          {showAction && spa.bookingMode === 'INSTANT' && <NextAppointment spa={spa.id} service={match.id} />}
        </div>}
        {showAction && (
          <div className="spa-card-footer">
            <p className="text-sm text-slate-500">
              {offer && <span>Code <strong className="break-all text-primary-900">{offer.code}</strong></span>}
              {!offer && !match && spa.startingPriceCents != null ? <>From <span className="block text-lg font-semibold tracking-tight text-primary-900">{inr(spa.startingPriceCents)}</span></> : null}
            </p>
            <Button as={Link} to={offer ? `/booking/offer/${spa.id}/${offer.serviceId}?${new URLSearchParams({ code: offer.code })}` : match ? `${page}#treatment-${match.id}` : `${page}#services`} state={state} size="sm" className="shrink-0 !rounded-full px-5 py-2.5"
              aria-label={`${offer ? "Book with offer" : bookLabel(spa.bookingMode)} at ${spa.name}`}>
              {offer ? "Book with offer" : bookLabel(spa.bookingMode)} <span aria-hidden="true">→</span>
            </Button>
          </div>
        )}
    </SpaCardLayout>
  );
};

export default SpaCard;
