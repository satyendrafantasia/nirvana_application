import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { searchSpasPage } from '../../api/spaApi';
import client from '../../api/client';
import SpaCard from '../../components/spa/SpaCard';
import Button from '../../components/common/Button';
import FeatureBand from '../../components/common/FeatureBand';
import { treatmentPhotoId } from '../../components/spa/treatmentPhotos';
import NotFound from '../Static/NotFound';
import { CITIES, TREATMENTS } from './exploreData';

const titleCase = (s: string) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** A grid of real listed spas for a search, with a link to the full results. */
function SpaResults({ params, empty }: { params: Record<string, string>; empty: React.ReactNode }) {
  const results = useQuery({
    queryKey: ['spas', 'explore', params],
    queryFn: () => searchSpasPage({ ...params, page: 0, size: 9 })
  });
  const all = '/spas?' + new URLSearchParams(params).toString();
  if (results.isPending) return <p role="status" className="mt-6 text-sm text-slate-500">Loading spas…</p>;
  if (results.isError) return <p role="alert" className="mt-6">Unable to load spas right now. <Link className="underline" to={all}>Try the search</Link>.</p>;
  if (!results.data.spas.length) return <div className="listing-empty mt-6 space-y-3 text-sm text-slate-600">{empty}</div>;
  return (
    <>
      <p role="status" className="explore-count">{results.data.total === 1 ? '1 spa' : `${results.data.total} spas`} on Nirvana</p>
      <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {results.data.spas.map((spa) => <SpaCard key={spa.id} spa={spa} />)}
      </div>
      {results.data.total > results.data.spas.length && (
        <div className="mt-8 flex justify-center">
          <Button as={Link} to={all} variant="secondary">See all {results.data.total} spas</Button>
        </div>
      )}
    </>
  );
}

export function CitiesIndex() {
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <section className="about-hero">
        <p className="about-eyebrow">Explore</p>
        <h1>Spas by city</h1>
        <p className="about-lead">Find spa and massage time near you. Choose a city to see spas you can book on Nirvana.</p>
      </section>
      <ul className="explore-tiles">
        {CITIES.map((c) => (
          <li key={c.slug}><Link to={`/cities/${c.slug}`} className="explore-tile"><span>{c.name}</span><span aria-hidden="true">↗</span></Link></li>
        ))}
      </ul>
      <p className="mt-6 text-sm text-slate-600">Not listed? <Link className="underline" to="/spas">Search any area or city</Link>.</p>
    </div>
  );
}

export function CityPage() {
  const { city = '' } = useParams();
  const known = CITIES.find((c) => c.slug === city.toLowerCase());
  if (!/^[a-z-]{2,40}$/i.test(city)) return <NotFound />;
  const name = known?.name ?? titleCase(city);
  const search = known?.search ?? titleCase(city);
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <section className="about-hero">
        <p className="about-eyebrow"><Link to="/cities">Cities</Link></p>
        <h1>Spas in {name}</h1>
        <p className="about-lead">Compare spas in {name}: treatments, prices, photos and reviews, and book a free time online.</p>
        <div className="explore-chips">
          {TREATMENTS.slice(0, 6).map((t) => (
            <Link key={t.slug} to={`/spas?${new URLSearchParams({ city: search, serviceName: t.search })}`}>{t.name}</Link>
          ))}
        </div>
      </section>
      <section className="about-section" aria-label={`Spas in ${name}`}>
        <SpaResults params={{ city: search }} empty={<>
          <p>No spas in {name} take bookings on Nirvana yet.</p>
          <p><Link className="underline" to={`/spas?${new URLSearchParams({ city: search, source: 'google' })}`}>See spas in {name} on Google Maps</Link> or <Link className="underline" to="/cities">choose another city</Link>.</p>
        </>} />
      </section>
    </div>
  );
}

export function TreatmentsIndex() {
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <section className="about-hero">
        <p className="about-eyebrow">Explore</p>
        <h1>Spa treatments</h1>
        <p className="about-lead">Not sure what to book? A quick guide to common treatments, and the spas that offer them.</p>
      </section>
      <FeatureBand
        id="treatment-guide"
        eyebrow="TREATMENT GUIDE"
        title="Find the treatment that suits you"
        intro="What each treatment feels like, who it suits, and the spas on Nirvana that offer it."
        items={TREATMENTS.map((t) => ({
          title: t.name, text: t.short, photo: treatmentPhotoId(t.name), to: `/treatments/${t.slug}`, more: 'Read more'
        }))}
      />
    </div>
  );
}

export function TreatmentPage() {
  const { treatment = '' } = useParams();
  const t = TREATMENTS.find((x) => x.slug === treatment.toLowerCase());
  if (!t) return <NotFound />;
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <Link to="/treatments" className="spa-back mt-6">← All services</Link>
      <section className="about-hero">
        <p className="about-eyebrow"><Link to="/treatments">Treatments</Link></p>
        <h1>{t.name}</h1>
        <p className="about-lead">{t.about}</p>
      </section>
      <div className="about-grid about-grid-2 about-section">
        <div className="about-card">
          <h3>Good for</h3>
          <ul className="explore-list">{t.goodFor.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
        <div className="about-card">
          <h3>Before you go</h3>
          <p>{t.tips}</p>
          <p className="mt-3 text-xs text-slate-500">General information only, not medical advice. If you are pregnant or have a health condition, check with your doctor and tell the spa when you book.</p>
        </div>
      </div>
      <section className="about-section" aria-labelledby="treatment-spas">
        <p className="about-eyebrow">Book it</p>
        <h2 id="treatment-spas">Spas offering {t.name.toLowerCase()}</h2>
        <SpaResults params={{ serviceName: t.search }} empty={<p>No spas list this treatment yet. <Link className="underline" to="/spas">Browse all spas</Link>.</p>} />
      </section>
    </div>
  );
}

export type Offer = {
  code: string;
  discountType: 'PERCENTAGE' | 'FLAT';
  percentOff?: number;
  amountOffCents?: number;
  maxDiscountCents?: number;
  minOrderCents?: number;
  validTo: string;
  someTreatmentsOnly: boolean;
  spaId: number;
  spaName: string;
  spaCity?: string;
};

const inr = (cents: number) => '₹' + (cents / 100).toLocaleString('en-IN');
/** "20% off" and "Up to ₹300 · bookings of ₹1,500 or more" for an offer card. */
export function offerTerms(o: Offer) {
  const headline = o.discountType === 'PERCENTAGE' ? `${o.percentOff}% off` : `${inr(o.amountOffCents ?? 0)} off`;
  const terms = [
    o.discountType === 'PERCENTAGE' && o.maxDiscountCents ? `Up to ${inr(o.maxDiscountCents)}` : '',
    o.minOrderCents ? `Bookings of ${inr(o.minOrderCents)} or more` : '',
    o.someTreatmentsOnly ? 'Selected treatments' : 'All treatments'
  ].filter(Boolean);
  return { headline, terms };
}

function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="offer-code"
      onClick={() => {
        void navigator.clipboard?.writeText(code).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        });
      }}
      aria-label={`Copy code ${code}`}
    >
      <span className="font-mono">{code}</span>
      <span className="offer-code-action" aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

export function OffersPage() {
  const offers = useQuery({ queryKey: ['public-offers'], queryFn: async () => (await client.get<Offer[]>('/api/offers')).data });
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <section className="about-hero">
        <p className="about-eyebrow">Offers</p>
        <h1>Spa offers and discount codes</h1>
        <p className="about-lead">Current offers from spas on Nirvana. Copy a code, book at that spa, and enter it at checkout.</p>
      </section>
      <section className="about-section" aria-label="Current offers">
        {offers.isPending && <p role="status" className="text-sm text-slate-500">Loading offers…</p>}
        {offers.isError && <p role="alert">Unable to load offers right now. Please try again shortly.</p>}
        {offers.data && offers.data.length === 0 && (
          <div className="listing-empty space-y-3 text-sm text-slate-600">
            <p className="text-base font-semibold text-primary-900">No offers right now</p>
            <p>Spas add new offers from time to time. In the meantime, <Link className="underline" to="/spas">browse spas</Link> or <Link className="underline" to="/packages">see wellness packages</Link>.</p>
          </div>
        )}
        {!!offers.data?.length && (
          <ul className="offer-grid">
            {offers.data.map((o) => {
              const { headline, terms } = offerTerms(o);
              return (
                <li key={o.code} className="offer-card">
                  <p className="offer-headline">{headline}</p>
                  <p className="offer-spa">
                    <Link to={`/spas/${o.spaId}`}>{o.spaName}</Link>
                    {o.spaCity && <span>{o.spaCity}</span>}
                  </p>
                  <ul className="offer-terms">{terms.map((t) => <li key={t}>{t}</li>)}</ul>
                  <CopyCode code={o.code} />
                  <p className="offer-ends">Ends {new Date(o.validTo).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                  <Button as={Link} to={`/spas/${o.spaId}#services`} size="sm" className="mt-3 w-full !rounded-full">Book at this spa</Button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-8 text-xs text-slate-500">
          Each code works only at the spa shown and until its end date, and may have a limit per customer or a total number of uses. The final discount is shown at checkout before you pay.
          Own a spa? <Link className="underline" to="/partners">List your offers on Nirvana</Link>.
        </p>
      </section>
    </div>
  );
}
