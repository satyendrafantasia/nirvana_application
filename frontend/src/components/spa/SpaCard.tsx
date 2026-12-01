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
    <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" fill="currentColor">
      <path fillRule="evenodd" d="M10 18s6-5.2 6-10A6 6 0 1 0 4 8c0 4.8 6 10 6 10Zm0-7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" clipRule="evenodd" />
    </svg>
  );
}

export function SpaCardLayout({ cover, coverLinked = true, name, href, linkState, location, fullAddress, address, rating, count, children }: {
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
    <article className="card spa-card flex min-w-0 flex-col overflow-hidden">
      <div className="relative h-52 w-full overflow-hidden">
        {href && coverLinked ? <Link to={href} state={linkState} tabIndex={-1} aria-hidden="true" className="block h-full">{cover}</Link> : cover}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold leading-snug text-slate-800">
              {href ? <Link to={href} state={linkState} className="hover:underline">{name}</Link> : name}
            </h3>
            {line && (
              <p className="mt-1 flex items-start gap-1 text-sm text-slate-500" title={whole && whole !== line ? whole : undefined}>
                <Pin />
                <span className="line-clamp-1">{line}</span>
                {whole && whole !== line && <span className="sr-only">. Address: {whole}</span>}
              </p>
            )}
          </div>
          {rating != null && <RatingBadge rating={rating} count={count} />}
        </div>
        {children}
      </div>
    </article>
  );
}

const SpaCard = ({ spa, showAction = true, fromResults = false }: SpaCardProps) => {
  const page = `/spas/${spa.id}`;
  const state = fromResults ? { fromResults: true } : undefined;
  return (
    // No reviews yet: show no stars rather than "0.0".
    <SpaCardLayout name={spa.name} href={page} linkState={state} location={locationLine(spa.area, spa.city)} fullAddress={spa.address}
      rating={spa.reviewCount ? spa.rating : undefined} count={spa.reviewCount} coverLinked={false}
      // Swipe for more photos; they load only as the guest swipes.
      cover={<SpaPhotoCarousel spaId={spa.id} name={spa.name} cover={spa.coverImage} href={page} linkState={state} className="h-full"
          sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 400px" />}>
        {(spa.categories?.length || spa.distanceKm) ? (
          <div className="flex flex-wrap gap-2 text-xs text-slate-600">
            {spa.categories?.map((category) => (
              <span key={category} className="rounded-full bg-primary-50 px-3 py-1 text-primary-700">
                {category}
              </span>
            ))}
            {spa.distanceKm && <LocationChip distanceKm={spa.distanceKm} city={spa.city} />}
          </div>
        ) : null}
        {showAction && (
          <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="text-sm text-slate-600">
              {spa.startingPriceCents ? <>From <span className="font-semibold text-slate-800">{inr(spa.startingPriceCents)}</span></> : null}
            </p>
            <Button as={Link} to={`${page}#services`} state={state} size="sm" aria-label={`${bookLabel(spa.bookingMode)} at ${spa.name}`}>
              {bookLabel(spa.bookingMode)}
            </Button>
          </div>
        )}
    </SpaCardLayout>
  );
};

export default SpaCard;
