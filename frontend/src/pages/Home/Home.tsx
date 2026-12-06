import HomeHero from './HomeHero';
import { useEffect, useState } from 'react';
import NearbySpas from './NearbySpas';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import CatalogueSearch from '../../components/spa/CatalogueSearch';
import HomeOffers from './HomeOffers';
import { displayCity, rememberCity, lastCity, setHomepageCity } from '../Info/cityOffers';
import FeaturedSpas from './FeaturedSpas';
import { useHomepageCity } from './useHomepageCity';
import { useAuth } from '../../hooks/useAuth';
import FeatureBand, { type Feature } from '../../components/common/FeatureBand';

/** Illustrative stock photographs (Pexels license), the same set the demo spas use. */
const pexels = (id: number, width: number) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${width}`;

const RITUALS = [
  { index: '01 / RESTORE', symbol: '◌', title: 'Release the day.', text: 'Explore massages & body treatments', to: '/spas?serviceName=Massage', photo: 3230236 },
  { index: '02 / RENEW', symbol: '✳', title: 'Find your glow.', text: 'Discover facials & skin rituals', to: '/spas?serviceName=Facial', photo: 7795398 },
  { index: '03 / REPEAT', symbol: '∞', title: 'Make it a ritual.', text: 'Explore wellness packages', to: '/packages', photo: 6187646 }
];

/** Why book through Nirvana: what it does for a guest, as the About page describes it. */
const WHY_NIRVANA: Feature[] = [
  { title: 'The right spa, nearby', text: 'Search by area, spa or treatment, and narrow it down by rating, price or what is open now.', photo: 9795002 },
  { title: 'Real prices, up front', text: 'Every treatment with its duration and price, from the spa itself, and the total before you confirm.', photo: 39344587 },
  { title: 'Your therapist, your time', text: 'See the therapists, pick one if you like, and choose a free time that suits you.', photo: 3865493 },
  { title: 'Pay your way', text: 'Pay securely online, or at the spa where it offers that.', photo: 4968635 },
  { title: 'Packages and gift cards', text: 'Wellness packages for regular visits, and gift cards to send someone a little time for themselves.', photo: 12899589 },
  { title: 'Every booking in one place', text: 'Reminders and calendar invites, and reschedule or cancel within the spa’s policy.', photo: 8244386 }
];

const Home = () => {
  // Counts presses of the search panel's "Spas near me": each one runs the nearby search below.
  const [nearbyAsk, setNearbyAsk] = useState(0);
  const [nearbyCity, setNearbyCity] = useState('');
  const navigate = useNavigate();
  const { user } = useAuth();

  const [params] = useSearchParams();
  const chosen = displayCity(params.get("city"));
  const detected = useHomepageCity(user?.id);
  const city = displayCity(chosen || nearbyCity || lastCity() || detected);
  useEffect(() => { if (chosen) rememberCity(chosen); }, [chosen]);
  useEffect(() => {
    setHomepageCity(city);
    return () => setHomepageCity('');
  }, [city]);

  return (
    <div className="home-shell mx-auto max-w-6xl px-4 py-10">
      <HomeHero />
      <section id="find-your-spa" className="search-panel" aria-label="Find a spa">
        <div className="search-heading"><h2>Where will you unwind?</h2></div>
        {/* Only spas on Nirvana, as only they can be booked. Nearby uses the catalogue section below. */}
        <CatalogueSearch onSearch={(filters) => navigate(`/spas?${filters}`)}
          onNearby={() => setNearbyAsk((n) => n + 1)} />
      </section>
      {!nearbyAsk && <HomeOffers city={city} />}
      <NearbySpas ask={nearbyAsk} onCityChange={setNearbyCity} />
      {!!nearbyAsk && <HomeOffers city={city} />}
      <div className="wellness-strip"><span>TIME WELL SPENT</span><p>Discover your space</p><span aria-hidden="true">✳</span><p>Choose your ritual</p><span aria-hidden="true">✳</span><p>Make it your moment</p></div>
      <section className="ritual-grid" aria-label="Explore wellness">
        {RITUALS.map((r) => (
          <Link key={r.index} to={r.to} className="ritual-card">
            <span className="ritual-photo">
              <img src={pexels(r.photo, 640)} srcSet={`${pexels(r.photo, 640)} 640w, ${pexels(r.photo, 960)} 960w`}
                sizes="(min-width:768px) 360px, 100vw" alt="" loading="lazy" decoding="async" width="640" height="427" />
            </span>
            <span className="ritual-index">{r.index}</span>
            <span className="ritual-symbol" aria-hidden="true">{r.symbol}</span>
            <h3>{r.title}</h3><p>{r.text}</p>
            <span className="ritual-arrow" aria-hidden="true">↗</span>
          </Link>
        ))}
      </section>

      <FeaturedSpas key={user?.id ?? 'guest'} city={city} />

      <FeatureBand id="why-nirvana" eyebrow="WHY CHOOSE NIRVANA" title="Spa time, made simple"
        intro="Find, book and enjoy a spa visit, all in one place." items={WHY_NIRVANA} />
    </div>
  );
};

export default Home;
