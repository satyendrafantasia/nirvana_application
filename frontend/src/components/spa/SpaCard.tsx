import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import { Link } from 'react-router-dom';
import { Spa } from '../../types/spa';
import RatingBadge from './RatingBadge';
import LocationChip from './LocationChip';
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
export const locationLine = (area?: string, city?: string) => {
  const a = area?.trim(), c = city?.trim();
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

export function SpaCardLayout({ cover, coverLinked = true, name, href, linkState, location, fullAddress, address, rating, count, offerLabel, children }: {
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
  /** The whole address, offered on hover and to screen readers. */
  fullAddress?: string;
  address?: string;
  rating?: number;
  count?: number;
  children: React.ReactNode;
}) {
  const line = location || address;
  const whole = fullAddress || address;
  return (
    <article className={`spa-card flex min-w-0 flex-col${offerLabel ? ' spa-card-offer' : ''}`}>
      <div className="spa-card-cover">
        {href && coverLinked ? <Link to={href} state={linkState} tabIndex={-1} aria-hidden="true" className="block h-full">{cover}</Link> : cover}
        {offerLabel && <span className="spa-offer-ribbon">{offerLabel}</span>}
        {rating != null && <div className="spa-card-rating"><RatingBadge rating={rating} count={count} /></div>}
      </div>
      <div className="flex flex-1 flex-col gap-3 px-5 pb-5 pt-4">
        <div className="min-w-0">
          <h3 className="text-xl font-semibold leading-snug text-primary-900">
            {href ? <Link to={href} state={linkState} className="spa-card-title">{name}</Link> : name}
          </h3>
          {line && (
            <p className="mt-1.5 flex items-start gap-1.5 text-sm text-slate-500" title={whole && whole !== line ? whole : undefined}>
              <Pin />
              <span className="line-clamp-1">{line}</span>
              {whole && whole !== line && <span className="sr-only">. Address: {whole}</span>}
            </p>
          )}
        </div>
        {children}
      </div>
    </article>
  );
}

function NextAppointment({ spa, service }: {spa: string; service: number}) {
  const [asked, setAsked] = useState(false);
  const time = useQuery({
    queryKey: ['next-appointment',spa,service], enabled: asked, retry: false,
    queryFn: async () => (await client.get<{start: string | null; timezone: string; guests: number}>(
      `/api/spas/${spa}/services/${service}/slots/next`)).data
  });
  if (!asked || time.isError) return <button type="button" className="text-sm font-medium underline"
    onClick={() => { if (asked) void time.refetch(); else setAsked(true); }}>
    {asked ? 'Couldn’t check times · Retry' : 'Check next appointment'}</button>;
  return <p role="status" className="text-sm">{!time.data ? 'Checking times…' : time.data.start
    ? 'Next appointment · ' + new Intl.DateTimeFormat('en-IN',{timeZone:time.data.timezone,weekday:'short',day:'numeric',
        month:'short',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(time.data.start))
    : 'No appointments in the booking window'}</p>;
}
const SpaCard = ({ spa, showAction = true, fromResults = false, searchEntry }: SpaCardProps) => {
  const page = `/spas/${spa.id}`;
  const offer = fromResults ? spa.bookingOffer : undefined;
  const formatPrice = (cents: number) => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: offer?.currency || 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2
  }).format(cents / 100);
  const match = spa.matchedTreatment;
  const state = fromResults ? { fromResults: true, searchEntry } : undefined;
  return (
    // No reviews yet: show no stars rather than "0.0".
    <SpaCardLayout offerLabel={offer ? `Save ${formatPrice(offer.savingCents)}` : undefined} name={spa.name} href={page} linkState={state} location={locationLine(spa.area, spa.city)} fullAddress={spa.address}
      rating={spa.reviewCount ? spa.rating : undefined} count={spa.reviewCount} coverLinked={false}
      // Swipe for more photos; they load only as the guest swipes.
      cover={<SpaPhotoCarousel spaId={spa.id} name={spa.name} cover={spa.coverImage} href={page} linkState={state} className="h-full"
          sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 400px" />}>
        {(spa.categories?.length || spa.distanceKm != null) ? (
          <div className="flex flex-wrap gap-2 text-xs text-slate-600">
            {spa.categories?.map((category) => (
              <span key={category} className="spa-card-tag">
                {category}
              </span>
            ))}
            {spa.distanceKm != null && <LocationChip distanceKm={spa.distanceKm} city={spa.city} />}
          </div>
        ) : null}
        {offer && <div className="spa-offer-treatment">
          <p className="font-semibold">{offer.treatment}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
            <span>{offer.minutes} min</span><span aria-hidden="true">·</span>
            <strong className="text-lg"><span className="sr-only">Offer price </span>{formatPrice(offer.priceCents - offer.savingCents)}</strong>
            <del><span className="sr-only">Regular price </span>{formatPrice(offer.priceCents)}</del>
          </p>
          {match && <NextAppointment spa={spa.id} service={offer.serviceId} />}
        </div>}
        {!offer && match && <div className="rounded-xl bg-primary-50 px-3 py-2">
          <p className="font-semibold text-primary-900">{match.name}</p>
          <p className="text-sm text-primary-800">{match.durationMinutes} min · {new Intl.NumberFormat('en-IN',
            {style:'currency', currency:match.currency, maximumFractionDigits:2}).format(match.priceCents / 100)}</p>
          {spa.bookingMode === 'INSTANT' && <NextAppointment spa={spa.id} service={match.id} />}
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
