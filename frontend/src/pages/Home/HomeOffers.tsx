import { Link } from 'react-router-dom';
import { offersUrl, useCityOffers } from '../Info/cityOffers';
import { pexelsPhoto, treatmentPhotoId } from '../../components/spa/treatmentPhotos';

export default function HomeOffers({city}: {city: string}) {
  const offers = useCityOffers(city);
  if (!city || !offers.data?.length) return null;
  return <section id="offers" className="city-offers" aria-labelledby="home-offers-heading">
    <header><h2 id="home-offers-heading">Offers in {city}</h2>
      <Link to={offersUrl(city)}>View all offers in {city} <span aria-hidden="true">↗</span></Link></header>
    <div className="city-offer-rail">{offers.data.slice(0,3).map(g =>
      <Link className="city-offer-tile" key={g.key} to={offersUrl(city,g.key)}>
        <img src={pexelsPhoto(treatmentPhotoId(g.title),480)} alt="" loading="lazy" width="200" height="260" />
        <div><strong>{g.headline}</strong><h3>{g.title}</h3>
          {g.conditions.length > 0 && <p>{g.conditions.join(' · ')}</p>}
          <span>See {g.spas.size} {g.spas.size === 1 ? 'spa' : 'spas'} <b aria-hidden="true">→</b></span>
        </div>
      </Link>)}</div>
  </section>;
}
