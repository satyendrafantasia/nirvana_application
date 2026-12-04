import HomeHero from './HomeHero';
import { lazy, Suspense, useState } from 'react';
const Discovery = lazy(() => import('../Discovery/Discovery'));
import NearbySpas from './NearbySpas';
import SearchSource, { type SpaSource } from '../../components/spa/SearchSource';
import { Link, useNavigate } from 'react-router-dom';
import CatalogueSearch from '../../components/spa/CatalogueSearch';
import FeaturedSpas from './FeaturedSpas';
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
  const [source, setSource] = useState<SpaSource>('nirvana');
  // Counts presses of the search panel's "Spas near me": each one runs the nearby search below.
  const [nearbyAsk, setNearbyAsk] = useState(0);
  const navigate = useNavigate();
  const { user } = useAuth();

  return (
    <div className="home-shell mx-auto max-w-6xl px-4 py-10">
      <HomeHero />
      <section id="find-your-spa" className="search-panel" aria-label="Find a spa">
        <div className="search-heading"><h2>Where will you unwind?</h2><SearchSource value={source} onChange={setSource} /></div>
        {source === 'google' ? (user ? <Suspense fallback={<p role="status">Loading spa search…</p>}><Discovery embedded /></Suspense> : (
          <Link className="font-semibold underline" to="/auth/login?redirect=%2Fspas%3Fsource%3Dgoogle">Sign in to search Google Places</Link>
        )) : <CatalogueSearch onSearch={(filters) => navigate(`/spas?${filters}`)}
          // Nearby means spas that can be booked, so it uses the catalogue section below, not Google.
          onNearby={() => setNearbyAsk((n) => n + 1)} />}
      </section>
      <NearbySpas ask={nearbyAsk} />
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

      <FeaturedSpas key={user?.id ?? 'guest'} userId={user?.id} />

      <FeatureBand id="why-nirvana" eyebrow="WHY CHOOSE NIRVANA" title="Spa time, made simple"
        intro="Find, book and enjoy a spa visit, all in one place." items={WHY_NIRVANA} />
    </div>
  );
};

export default Home;
