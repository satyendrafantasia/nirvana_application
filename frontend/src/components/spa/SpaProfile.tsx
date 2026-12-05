import { AppointmentForm, usePolicy, modeText } from '../../pages/Owner/AppointmentOperations';
import { type MouseEvent, ReactNode, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { getSpaServices } from '../../api/spaApi';
import { SpaPackages } from './SpaPackages';
import { useBookingFlow } from '../../hooks/useBookingFlow';
import { track, trackSearch } from '../../telemetry';
import { Service } from '../../types/spa';
import Button from '../common/Button';
import RatingBadge from './RatingBadge';
import ServiceCard from './ServiceCard';
import SpaTherapists from './SpaTherapists';
import type { PublicTherapistProfile } from '../../types/spa';

export type ProfileReview = {
  id: string;
  author?: ReactNode;
  avatar?: string;
  rating?: number;
  title?: string;
  text?: string;
  when?: string;
  link?: string;
  /** The spa's public reply. */
  reply?: string;
  /** e.g. a Report link */
  actions?: ReactNode;
};

export type SpaProfileProps = {
  back: { to: string; label: string } | { onClick: () => void; label: string };
  name: string;
  address?: string;
  rating?: number;
  reviewCount?: number;
  about?: string;
  /** Shown as a warning chip, for example "temporarily closed". */
  notice?: string;
  openNow?: boolean;
  /** Who the information comes from, when it is not Nirvana's own. */
  source?: ReactNode;
  storefrontActions?: ReactNode;
  media: ReactNode;
  /** Reasons to choose this spa, shown just before Reviews. */
  highlights?: ReactNode;
  /** Tips for before and after a visit, shown before Location. */
  visitTips?: ReactNode;
  /** A photo gallery section, on spas with photos to show. */
  gallery?: ReactNode;
  additionalReviews?: ReactNode;
  hours?: string[];
  phone?: string;
  website?: string;
  email?: string;
  amenities?: string[];
  /** Set once the spa is onboarded on Nirvana: turns on its services, prices and packages. */
  spaId?: string;
  publicTherapists?: PublicTherapistProfile[];
  therapistTypesAvailable?: string[];
  reviews?: ProfileReview[];
  reviewsTitle: string;
  reviewsNote?: string;
  reviewsState?: 'loading' | 'error';
  /** What to search Google Maps for: an address, "lat,lng" or the spa's name and address. */
  mapQuery: string;
  googlePlaceId?: string;
  mapUrl: string;
  children?: ReactNode;
};

const SECTIONS = [
  ['about', 'About'],
  ['services', 'Services'],
  ['therapists', 'Therapist'],
  ['gallery', 'Gallery'],
  ['packages', 'Packages'],
  ['reviews', 'Reviews'],
  ['location', 'Location']
] as const;

export const directionsUrl = (destination: string, placeId?: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}` +
  (placeId ? `&destination_place_id=${encodeURIComponent(placeId)}` : '');

/** A Google map of the spa. Needs a browser key for the free Maps Embed API; without one there is no map. */
export const embedUrl = (query: string, placeId?: string, key?: string) =>
  key
    ? `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(key)}&q=${encodeURIComponent(
        placeId ? `place_id:${placeId}` : query
      )}`
    : undefined;

function Section({
  id,
  eyebrow,
  title,
  children
}: {
  id: string;
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="spa-section">
      <p className="eyebrow">
        <span /> {eyebrow}
      </p>
      <h2 id={`${id}-heading`}>{title}</h2>
      {children}
    </section>
  );
}

/** Where an owner starts claiming this listing; sign-in returns them here. */
export const claimUrl = (placeId?: string) =>
  placeId ? `/owner/claim?place=${encodeURIComponent(placeId)}` : '/owner/claim';

function NotListed({
  what,
  website,
  placeId
}: {
  what: string;
  website?: string;
  placeId?: string;
}) {
  return (
    <div className="listing-empty space-y-2 text-sm text-slate-600">
      <p>
        This spa has not published its {what} on Nirvana yet. Google Maps does not provide them, so
        they appear here once the spa joins Nirvana.
      </p>
      <p>
        {website && (
          <>
            <a className="underline" href={website} target="_blank" rel="noreferrer">
              Check the spa's website
            </a>{' '}
            ·{' '}
          </>
        )}
        <Link className="underline" to={claimUrl(placeId)}>
          Own this spa? Claim this listing
        </Link>
      </p>
    </div>
  );
}

function SpaServices({ spaId, spaName, canBook }: {
  spaId: string;
  spaName: string;
  canBook: boolean;
}) {
  const navigate = useNavigate();
  const searchEntry = useLocation().state?.searchEntry;
  const { setSpa, setService } = useBookingFlow();
  const services = useQuery({
    queryKey: ['spa-services', spaId],
    queryFn: () => getSpaServices(spaId)
  });
  const book = (service: Service) => {
    setSpa(spaId, spaName);
    setService(service);
    track('select_service');
    trackSearch('search_booking_start', searchEntry);
    navigate('/booking');
  };
  return (
    <>
      {services.isLoading && <p role="status">Loading treatments…</p>}
      {services.isError && (
        <p role="alert">
          Treatments could not be loaded.{' '}
          <button className="underline" onClick={() => void services.refetch()}>
            Retry
          </button>
        </p>
      )}
      {services.data?.length === 0 && <p>This spa has no published treatments yet.</p>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {services.data?.map((service) => (
          <ServiceCard key={service.id} service={service} onBook={canBook ? book : undefined} />
        ))}
      </div>
    </>
  );
}

export { SpaPackages };

export function ReviewCards({ reviews }: { reviews?: ProfileReview[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {reviews?.map((review) => (
        <article key={review.id} className="spa-review">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {review.avatar && (
              <img
                src={review.avatar}
                alt=""
                loading="lazy"
                width={32}
                height={32}
                className="rounded-full"
              />
            )}
            {review.author}
            {review.rating != null && <RatingBadge rating={review.rating} />}
          </div>
          {review.title && <p className="font-semibold text-slate-900">{review.title}</p>}
          <p className="whitespace-pre-line break-words leading-relaxed">{review.text}</p>
          {review.reply && (
            <div className="border-l-4 border-primary-200 pl-3 text-sm">
              <p className="font-medium text-slate-900">Reply from the spa</p>
              <p className="whitespace-pre-line break-words">{review.reply}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            {review.when}
            {review.actions}
            {review.link && (
              <a className="underline" href={review.link} target="_blank" rel="noreferrer">
                Original review
              </a>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

/** The full page for one spa: the same layout whether the facts come from Google or from Nirvana. */
export default function SpaProfile(p: SpaProfileProps) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  // Section jumps belong to this detail visit; Back should still return to its search.
  const jumpToSection = (event: MouseEvent<HTMLAnchorElement>) => {
    if ('to' in p.back || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const hash = event.currentTarget.hash;
    const section = document.getElementById(hash.slice(1));
    if (!section) return;
    event.preventDefault();
    navigate({ pathname: location.pathname, search: location.search, hash }, {
      replace: true, state: location.state, preventScrollReset: true
    });
    section.scrollIntoView();
  };
  const policy = usePolicy(user ? p.spaId : undefined);
  const mode = user ? policy.data?.mode : undefined;
  const signInFor = (section: string) =>
    '/auth/login?redirect=' + encodeURIComponent(location.pathname + location.search + '#' + section);
  // Mount the contact details on first expansion, then allow closing transitions to reverse.
  const [more, setMore] = useState<boolean>();
  const directions = directionsUrl(p.mapQuery, p.googlePlaceId);
  const map = embedUrl(p.mapQuery, p.googlePlaceId, import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY);
  const hasMore = !!(p.phone || p.website || p.email || p.hours?.length);
  return (
    <div className="spa-profile mx-auto max-w-6xl px-4 py-6 sm:py-10">
      {'to' in p.back ? (
        <Link to={p.back.to} className="spa-back">
          ← {p.back.label}
        </Link>
      ) : (
        <button type="button" onClick={p.back.onClick} className="spa-back">
          ← {p.back.label}
        </button>
      )}

      <header className="spa-hero">
        <div className="spa-hero-copy">
          {p.source}
          <h1 className="break-words text-[2.5rem] font-medium leading-[1.05] tracking-[-0.05em] text-primary-900 sm:text-6xl">
            {p.name}
          </h1>
          {p.address && (
            <address className="flex items-start gap-2 not-italic leading-relaxed text-slate-600">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-primary-500" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" />
              </svg>
              {p.address}
            </address>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <RatingBadge rating={p.rating} count={p.reviewCount} />
            {p.openNow != null && (
              <span className={p.openNow ? 'spa-chip spa-chip-open' : 'spa-chip'}>
                {p.openNow ? 'Open now' : 'Closed now'}
              </span>
            )}
            {p.notice && <span className="spa-chip spa-chip-warn">{p.notice}</span>}
            {p.spaId && mode && <span className="spa-chip spa-chip-open">{modeText[mode]}</span>}
          </div>
          <div className="spa-hero-actions">
            <Button as="a" href="#services" onClick={jumpToSection}>
              {p.spaId ? 'Choose a treatment' : 'Services & prices'}
            </Button>
            <Button as="a" variant="secondary" href={directions} target="_blank" rel="noreferrer">
                Get directions ↗
              </Button>
              {p.storefrontActions}
          </div>
        </div>
        <div className="spa-hero-media">{p.media}</div>
      </header>

      <nav aria-label="On this page" className="spa-tabs">
        {SECTIONS.filter(([id]) => (id !== 'therapists' || p.publicTherapists !== undefined) && (id !== 'gallery' || !!p.gallery)).map(([id, label]) => (
          <a key={id} href={`#${id}`} onClick={jumpToSection}>
            {label}
          </a>
        ))}
      </nav>

      <Section id="about" eyebrow="THE SPA" title={`About ${p.name}`}>
        {p.about ? (
          <p className="max-w-3xl leading-relaxed text-slate-700">{p.about}</p>
        ) : (
          <p className="text-slate-600">This spa has not added a description yet.</p>
        )}
        {!!p.amenities?.length && (
          <ul className="flex flex-wrap gap-2" aria-label="Amenities">
            {p.amenities.map((a) => (
              <li key={a} className="spa-chip">
                {a}
              </li>
            ))}
          </ul>
        )}
        {hasMore && (
          <div>
            <Button
              variant="secondary"
              aria-expanded={!!more}
              aria-controls="spa-more-details"
              onClick={() => setMore(open => !open)}
            >
              {more ? 'Hide details' : 'View more details'}
            </Button>
            <div id="spa-more-details" className="spa-details-reveal" data-open={!!more}
              aria-hidden={!more} ref={node => { if (node) node.inert = !more; }}>
              <div className="spa-details-clip">
              {more !== undefined && <dl className="spa-facts">
                {p.phone && (
                  <div>
                    <dt>Phone</dt>
                    <dd>
                      <a className="underline" href={'tel:' + p.phone.replace(/[^+0-9]/g, '')}>
                        {p.phone}
                      </a>
                    </dd>
                  </div>
                )}
                {p.website && (
                  <div>
                    <dt>Website</dt>
                    <dd>
                      <a
                        className="underline break-all"
                        href={p.website}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {p.website.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
                      </a>
                    </dd>
                  </div>
                )}
                {p.email && (
                  <div>
                    <dt>Email</dt>
                    <dd>
                      <a className="underline break-all" href={'mailto:' + p.email}>
                        {p.email}
                      </a>
                    </dd>
                  </div>
                )}
                {!!p.hours?.length && (
                  <div>
                    <dt>Opening hours</dt>
                    <dd>
                      <ul>
                        {p.hours.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                )}
              </dl>}
              </div>
            </div>
          </div>
        )}
      </Section>

      <Section id="services" eyebrow="THE MENU" title="Services and prices">
        {p.spaId ? (
          <>
            <SpaServices spaId={p.spaId} spaName={p.name} canBook={mode === 'INSTANT'} />
            {!user && !isLoading && (
              <Link className="mt-4 inline-block font-semibold text-primary-700 underline" to={signInFor('services')}>
                Sign in for booking options
              </Link>
            )}
            {mode === 'REQUEST' && <AppointmentForm key={p.spaId} spa={p.spaId} />}
            {mode === 'ENQUIRY' && (
              <p>
                Contact the spa for availability. {p.phone && <a href={'tel:' + p.phone}>{p.phone}</a>}{' '}
                {p.email && <a href={'mailto:' + p.email}>{p.email}</a>}
              </p>
            )}
            {user && !mode && (
              <p role="status">{policy.isError ? 'Unable to load booking options.' : 'Loading booking options…'}</p>
            )}
          </>
        ) : (
          <NotListed what="treatments and prices" website={p.website} placeId={p.googlePlaceId} />
        )}
      </Section>

      {p.publicTherapists && (
        <Section id="therapists" eyebrow="THE TEAM" title="Meet your therapists">
          <SpaTherapists profiles={p.publicTherapists} categories={p.therapistTypesAvailable ?? []} onJump={jumpToSection} />
        </Section>
      )}

      {p.gallery && (
        <Section id="gallery" eyebrow="GALLERY" title="A glimpse inside">
          {p.gallery}
        </Section>
      )}

      <Section id="packages" eyebrow="MEMBERSHIPS" title="Packages and memberships">
        {p.spaId && !user ? (
          !isLoading && <Link className="underline" to={signInFor('packages')}>Sign in to check package availability</Link>
        ) : p.spaId && mode==='INSTANT' ? (
          <SpaPackages spaId={p.spaId} />
        ) : (
          <NotListed what="packages" placeId={p.googlePlaceId} />
        )}
      </Section>

      {p.highlights}

      <Section id="reviews" eyebrow="WHAT GUESTS SAY" title={p.reviewsTitle}>
        {p.rating != null && (
          <p className="spa-score">
            <span className="text-5xl font-medium tracking-tight text-primary-900">{p.rating.toFixed(1)}</span>
            <span className="text-sm text-slate-600">
              out of 5{p.reviewCount ? ` · ${p.reviewCount.toLocaleString()} ratings` : ''}
              {p.reviewsNote ? ` · ${p.reviewsNote}` : ''}
            </span>
          </p>
        )}
        {p.reviewsState === 'loading' && <p role="status">Loading reviews…</p>}
        {p.reviewsState === 'error' && <p role="alert">Reviews could not be loaded.</p>}
        {!p.reviewsState && !p.reviews?.length && <p>No reviews yet.</p>}
        <ReviewCards reviews={p.reviews} />
        {p.additionalReviews}
      </Section>

      {p.visitTips}

      <Section id="location" eyebrow="GETTING THERE" title="Location">
        <div className="spa-location">
          {map && (
            <iframe
              title={`Map showing ${p.name}`}
              src={map}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          )}
          <div className="flex flex-col gap-4 p-6">
            {p.address && <address className="not-italic text-slate-700">{p.address}</address>}
            <div className="flex flex-wrap gap-3">
              <Button as="a" href={directions} target="_blank" rel="noreferrer">
                Navigate with Google Maps ↗
              </Button>
              <Button as="a" variant="secondary" href={p.mapUrl} target="_blank" rel="noreferrer">
                View on Google Maps ↗
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              Directions open in Google Maps and start from your current location.
            </p>
          </div>
        </div>
      </Section>

      {p.children}
    </div>
  );
}

