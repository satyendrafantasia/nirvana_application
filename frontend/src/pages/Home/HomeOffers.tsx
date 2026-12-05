import { Link } from 'react-router-dom';
import { money, offersUrl, useCityOffers, type OfferGroup } from '../Info/cityOffers';
import { pexelsPhoto, treatmentPhotoId } from '../../components/spa/treatmentPhotos';

/** How many offers the home page shows before sending guests to the full offers page. */
export const HOME_OFFER_LIMIT = 3;

const endDate = (iso: string) => new Date(iso.length === 10 ? iso + 'T12:00:00+05:30' : iso)
  .toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

/** What one offer card shows: who runs it, until when, and the lowest price it brings a treatment to. */
export function offerCard(group: OfferGroup) {
  const bySpa = [...group.spas.values()];
  const entries = bySpa.flat();
  const lastDay = entries.map(e => e.offer.coupon.validTo).filter(Boolean).sort().at(-1);
  const cheapest = entries.map(e => e.treatment).filter(t => t.offerPriceCents != null)
    .sort((a, b) => (a.offerPriceCents ?? 0) - (b.offerPriceCents ?? 0))[0];
  const first = bySpa[0]?.[0]?.offer.coupon.spaName ?? '';
  return {
    spas: bySpa.length > 1 ? `${first} + ${bySpa.length - 1} more` : first,
    until: lastDay ? 'Until ' + endDate(lastDay) : '',
    from: cheapest ? { now: money(cheapest.offerPriceCents ?? 0, cheapest.currency), was: money(cheapest.priceCents, cheapest.currency) } : null,
    cta: `See ${group.spas.size} ${group.spas.size === 1 ? 'spa' : 'spas'}`
  };
}

type View = { city: string; state: 'loading' | 'empty' | 'ready'; groups?: OfferGroup[] };

/** The offers band itself, apart from the request, so each state renders on its own. */
export function OffersBand({ city, state, groups = [] }: View) {
  return <section id="offers" className="city-offers" aria-labelledby="home-offers-heading" aria-busy={state === 'loading'}>
    <header className="city-offers-head">
      <div>
        <p className="city-offers-eyebrow">Curated offers</p>
        <h2 id="home-offers-heading">Offers in {city}</h2>
        <p className="city-offers-lead">Hand-picked savings on treatments at spas in {city}, applied when you book.</p>
      </div>
      {state !== 'empty' && <Link className="city-offers-all" to={offersUrl(city)}>
        View all offers<span className="sr-only"> in {city}</span> <span aria-hidden="true">↗</span>
      </Link>}
    </header>

    {state === 'loading' && <div className="city-offer-rail">
      <span className="sr-only" role="status">Loading offers in {city}…</span>
      {Array.from({ length: HOME_OFFER_LIMIT }, (_, i) => <div key={i} className="city-offer-skeleton" aria-hidden="true">
        <span /><span /><span /><span />
      </div>)}
    </div>}

    {state === 'empty' && <div className="city-offers-empty">
      <span className="city-offers-empty-mark" aria-hidden="true">✳</span>
      <div>
        <h3>No offers in {city} just now</h3>
        <p>Spas add new offers often. Every spa on Nirvana shows its full price before you book.</p>
      </div>
      <Link to={'/spas?' + new URLSearchParams({ city })}>Browse spas in {city} <span aria-hidden="true">→</span></Link>
    </div>}

    {state === 'ready' && <ul className="city-offer-rail">{groups.slice(0, HOME_OFFER_LIMIT).map(g => {
      const card = offerCard(g);
      return <li key={g.key}>
        <Link className="city-offer-tile" to={offersUrl(city, g.key)}>
          <div className="city-offer-photo">
            <img src={pexelsPhoto(treatmentPhotoId(g.title), 640)} alt="" loading="lazy" width="640" height="400" />
            <strong className="city-offer-badge">{g.headline}</strong>
            {card.until && <span className="city-offer-until">{card.until}</span>}
          </div>
          <div className="city-offer-body">
            <p className="city-offer-spa">{card.spas}</p>
            <h3>{g.title}</h3>
            {g.conditions.length > 0 && <p className="city-offer-terms">{g.conditions.join(' · ')}</p>}
            <div className="city-offer-foot">
              {card.from
                ? <p className="city-offer-price"><span>From <del><span className="sr-only">was </span>{card.from.was}</del></span> <b>{card.from.now}</b></p>
                : <p className="city-offer-price">Saved at checkout</p>}
              <span className="city-offer-cta">{card.cta}<span className="city-offer-arrow" aria-hidden="true">→</span></span>
            </div>
          </div>
        </Link>
      </li>;
    })}</ul>}
  </section>;
}

export default function HomeOffers({ city }: { city: string }) {
  const offers = useCityOffers(city);
  if (!city || offers.isError) return null;
  const state = offers.isPending ? 'loading' : offers.data.length ? 'ready' : 'empty';
  return <OffersBand city={city} state={state} groups={offers.data} />;
}
