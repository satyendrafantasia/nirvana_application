import { useContext, useEffect, useState, type ReactNode } from 'react';
import { AuthContext } from '../../contexts/AuthContext';
import { useHomepageCity } from '../Home/useHomepageCity';
import { Link, useSearchParams } from 'react-router-dom';
import { displayCity, lastCity, money, offersUrl, rememberCity, useCityOffers, type OfferGroup } from './cityOffers';
import { useSearchOptions } from '../../components/spa/CatalogueSearch';
import { pexelsPhoto, treatmentPhotoId } from '../../components/spa/treatmentPhotos';

const endsOn = (iso: string) => new Date(iso.length === 10 ? iso + 'T12:00:00+05:30' : iso)
  .toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

function CopyOfferCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  return <div className="offers-ticket">
    <span className="offers-ticket-label">Code</span>
    <code>{code}</code>
    <button type="button" aria-label={'Copy code ' + code} onClick={async () => {
      try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setCopied(false); }
    }}><span aria-live="polite">{copied ? 'Copied ✓' : 'Copy'}</span></button>
  </div>;
}

/** Each offer: a treatment photo and discount up top, then every spa running it with prices, its code and a booking link. */
export function OfferGroups({ city, groups }: { city: string; groups: OfferGroup[] }) {
  return <>{groups.map(g => <section key={g.key} className="offers-group" aria-labelledby={'offer-' + encodeURIComponent(g.key)}>
    <header className="offers-group-head">
      <img src={pexelsPhoto(treatmentPhotoId(g.title), 320)} alt="" loading="lazy" width="320" height="320" />
      <div>
        <h2 id={'offer-' + encodeURIComponent(g.key)}><span className="offers-badge">{g.headline}</span> {g.title}</h2>
        <ul className="offers-chips">
          <li>{g.spas.size} {g.spas.size === 1 ? 'spa' : 'spas'} in {city}</li>
          {g.conditions.map(c => <li key={c}>{c}</li>)}
        </ul>
      </div>
    </header>
    <div className="offers-spa-grid">{[...g.spas].map(([id, entries]) => <article key={id} className="offers-spa-card">
      <h3><Link to={'/spas/' + id}>{entries[0].offer.coupon.spaName}</Link></h3>
      <p className="offers-spa-place"><span aria-hidden="true">⌖</span> {[entries[0].offer.locality, city].filter(Boolean).join(' · ')}</p>
      {entries.map(({ offer, treatment: t }) => <div key={t.id} className="offers-treatment">
        <div className="offers-price-row">
          <span className="offers-minutes">{t.minutes} min</span>
          {t.offerPriceCents != null && t.priceCents > t.offerPriceCents &&
            <span className="offers-save">Save {money(t.priceCents - t.offerPriceCents, t.currency)}</span>}
        </div>
        {t.offerPriceCents == null
          ? <p className="offers-price"><b>{money(t.priceCents, t.currency)}</b> <small>per guest · discount depends on booking value</small></p>
          : <p className="offers-price">
              <b>{money(t.offerPriceCents, t.currency)}</b> <del><span className="sr-only">was </span>{money(t.priceCents, t.currency)}</del>
              <small>before tax</small>
            </p>}
        <CopyOfferCode code={offer.coupon.code} />
        <p className="offers-fine">Ends {endsOn(offer.coupon.validTo)}
          {offer.usesPerGuest ? ' · ' + offer.usesPerGuest + (offer.usesPerGuest === 1 ? ' use' : ' uses') + ' per guest' : ''}</p>
        <Link className="offers-book" to={'/booking/offer/' + id + '/' + t.id + '?' + new URLSearchParams({ code: offer.coupon.code })}>
          Book with offer<span className="sr-only">: {t.name} at {offer.coupon.spaName}</span> <span className="offers-book-arrow" aria-hidden="true">→</span>
        </Link>
      </div>)}
    </article>)}</div>
  </section>)}</>;
}

function Notice({ title, children, role }: { title: string; children?: ReactNode; role?: 'alert' }) {
  return <div className="offers-notice" role={role}>
    <span className="offers-notice-mark" aria-hidden="true">✳</span>
    <div><h2>{title}</h2>{children}</div>
  </div>;
}

export default function OffersPage() {
  const [params, setParams] = useSearchParams();
  const account = useContext(AuthContext);
  const inferred = useHomepageCity(account?.user?.id);
  const explicit = displayCity(params.get('city'));
  const city = explicit || lastCity() || displayCity(inferred);
  const selected = params.get('offer');
  const [draft, setDraft] = useState(city);
  useEffect(() => { setDraft(city); }, [city]);
  useEffect(() => { if (explicit) rememberCity(explicit); }, [explicit]);
  const options = useSearchOptions();
  const results = useCityOffers(city);
  const groups = (results.data || []).filter(g => !selected || g.key === selected);
  const spaCount = new Set(groups.flatMap(g => [...g.spas.keys()])).size;
  return <div className="city-offers-page mx-auto max-w-6xl px-4 py-8">
    <header className="offers-hero">
      <div>
        <p className="city-offers-eyebrow">Offers &amp; discount codes</p>
        <h1>{city ? 'Spa offers in ' + city : 'Spa offers and discount codes'}</h1>
        <p className="offers-hero-lead">{city
          ? `See what spas in ${city} are offering right now. Book from an offer and the discount is applied at checkout.`
          : 'Choose a city to see what its spas are offering right now.'}</p>
        {city && results.isSuccess && groups.length > 0 && <ul className="offers-hero-stats">
          <li><b>{groups.length}</b> {groups.length === 1 ? 'offer' : 'offers'}</li>
          <li><b>{spaCount}</b> {spaCount === 1 ? 'spa' : 'spas'}</li>
        </ul>}
      </div>
      <form className="offers-city-form" onSubmit={e => { e.preventDefault(); if (draft.trim()) setParams({ city: displayCity(draft) }); }}>
        <label htmlFor="offer-city">City</label>
        <div>
          <input id="offer-city" list="offer-cities" value={draft} required maxLength={100}
            onChange={e => setDraft(e.target.value)} placeholder="e.g. Gurugram" />
          <button type="submit">Show offers</button>
        </div>
        <datalist id="offer-cities">{options.data?.cities?.map(c => <option key={c.name} value={c.name} />)}</datalist>
      </form>
    </header>

    {selected && city && <Link className="offers-back" to={offersUrl(city)}><span aria-hidden="true">←</span> All offers in {city}</Link>}

    {!city ? <Notice title="Choose a city">
      <p>Type a city above to see its spa offers, or <Link to="/spas">browse every spa</Link>.</p>
    </Notice> : results.isPending ? <div className="offers-loading">
      <span className="sr-only" role="status">Loading offers in {city}…</span>
      <div className="offers-skeleton" aria-hidden="true"><span /><span /><span /><span /></div>
    </div> : results.isError ? <Notice title="Offers could not be loaded" role="alert">
      <p>Check your connection and try again.</p>
      <button type="button" className="offers-retry" onClick={() => void results.refetch()}>Retry</button>
    </Notice> : !groups.length && <Notice title={(selected ? 'This offer is no longer available' : 'No current spa offers') + ' in ' + city}>
      <p>Spas add new offers often. {selected ? <Link to={offersUrl(city)}>See every offer in {city}</Link>
        : <Link to={'/spas?' + new URLSearchParams({ city })}>Browse spas in {city}</Link>}.</p>
    </Notice>}

    {city && <OfferGroups city={city} groups={groups} />}
  </div>;
}
