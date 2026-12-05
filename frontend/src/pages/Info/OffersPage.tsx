import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '../../contexts/AuthContext';
import { useHomepageCity } from '../Home/useHomepageCity';
import { Link, useSearchParams } from 'react-router-dom';
import { displayCity, lastCity, money, offersUrl, rememberCity, useCityOffers } from './cityOffers';
import { useSearchOptions } from '../../components/spa/CatalogueSearch';

function CopyOfferCode({code}: {code: string}) {
  const [copied, setCopied] = useState(false);
  return <button type="button" aria-label={'Copy code ' + code} className="underline" onClick={async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setCopied(false); }
  }}>{code} · <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span></button>;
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
  return <div className="city-offers-page mx-auto max-w-6xl px-4 py-8">
    <header><h1>{city ? 'Spa offers in ' + city : 'Spa offers and discount codes'}</h1>
      <form onSubmit={e => { e.preventDefault(); if (draft.trim()) setParams({city:displayCity(draft)}); }}>
        <label htmlFor="offer-city">City</label><input id="offer-city" list="offer-cities" value={draft} required maxLength={100}
          onChange={e=>setDraft(e.target.value)} placeholder="e.g. Gurugram" />
        <datalist id="offer-cities">{options.data?.cities?.map(c=><option key={c.name} value={c.name}/>)}</datalist>
        <button type="submit">Show offers</button>
      </form>
    </header>
    {selected && city && <Link className="underline" to={offersUrl(city)}>All offers in {city}</Link>}
    {!city ? <p>Choose a city to see its spa offers.</p> : results.isPending ? <p role="status">Loading offers…</p> :
      results.isError ? <p role="alert">Offers could not be loaded. <button onClick={()=>void results.refetch()}>Retry</button></p> :
      !groups.length && <p>{selected ? 'This offer is no longer available' : 'No current spa offers'} in {city}.</p>}
    {groups.map(g => <section key={g.key} className="offer-list-group">
      <h2>{g.headline} · {g.title}</h2>
      <p>{g.spas.size} {g.spas.size === 1 ? 'spa' : 'spas'} in {city}{g.conditions.length ? ' · ' + g.conditions.join(' · ') : ''}</p>
      <div className="offer-spa-grid">{[...g.spas].map(([id,entries]) => <article key={id}>
        <h3><Link to={'/spas/' + id}>{entries[0].offer.coupon.spaName}</Link></h3>
        <p>{[entries[0].offer.locality, city].filter(Boolean).join(' · ')}</p>
        {entries.map(({offer,treatment:t})=><div key={t.id} className="offer-spa-treatment">
          <p>{t.minutes} min · {t.offerPriceCents == null ? <>{money(t.priceCents,t.currency)} per guest · Discount subject to booking value</> : <><del>{money(t.priceCents,t.currency)}</del> <strong>{money(t.offerPriceCents,t.currency)}</strong> before tax</>}</p>
          <p><CopyOfferCode code={offer.coupon.code} /> · Ends {new Date(offer.coupon.validTo).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'})}
            {offer.usesPerGuest ? ' · ' + offer.usesPerGuest + (offer.usesPerGuest === 1 ? ' use' : ' uses') + ' per guest' : ''}</p>
          <Link className="offer-book" to={'/booking/offer/'+id+'/'+t.id+'?'+new URLSearchParams({code:offer.coupon.code})}>Book with offer <span aria-hidden="true">→</span></Link>
        </div>)}
      </article>)}</div>
    </section>)}
  </div>;
}
