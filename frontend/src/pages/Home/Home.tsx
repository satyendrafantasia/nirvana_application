import HomeHero from './HomeHero';
import { lazy, Suspense, useState } from 'react';
const Discovery = lazy(() => import('../Discovery/Discovery'));
import NearbySpas from './NearbySpas';
import SearchSource, { type SpaSource } from '../../components/spa/SearchSource';
import { Link, useNavigate } from 'react-router-dom';
import CatalogueSearch from '../../components/spa/CatalogueSearch';
import FeaturedSpas from './FeaturedSpas';
import { useAuth } from '../../hooks/useAuth';

const Home = () => {
  const [source, setSource] = useState<SpaSource>('nirvana');
  const [nearby, setNearby] = useState(false);
  const navigate = useNavigate();
  const { user } = useAuth();

  return (
    <div className="home-shell mx-auto max-w-6xl px-4 py-10">
      <HomeHero />
      <section id="find-your-spa" className="search-panel" aria-label="Find a spa">
        <div className="search-heading"><h2>Where will you unwind?</h2><SearchSource value={source} onChange={(next) => { setNearby(false); setSource(next); }} /></div>
        {source === 'google' ? (user ? <Suspense fallback={<p role="status">Loading spa search…</p>}><Discovery embedded startNearby={nearby} /></Suspense> : (
          <Link className="font-semibold underline" to="/auth/login?redirect=%2Fspas%3Fsource%3Dgoogle">Sign in to search Google Places</Link>
        )) : <CatalogueSearch onSearch={(filters) => navigate(`/spas?${filters}`)}
          onNearby={() => {
            if (!user) { navigate('/spas?source=google'); return; }
            setNearby(true);
            setSource('google');
          }} />}
      </section>
      <NearbySpas signedIn={!!user} />
      <div className="wellness-strip"><span>TIME WELL SPENT</span><p>Discover your space</p><span aria-hidden="true">✳</span><p>Choose your ritual</p><span aria-hidden="true">✳</span><p>Make it your moment</p></div>
      <section className="ritual-grid" aria-label="Explore wellness">
        <Link to="/spas?serviceName=Massage" className="ritual-card"><span className="ritual-index">01 / RESTORE</span><span className="ritual-symbol" aria-hidden="true">◌</span><h3>Release the day.</h3><p>Explore massages & body treatments</p><span className="ritual-arrow" aria-hidden="true">↗</span></Link>
        <Link to="/spas?serviceName=Facial" className="ritual-card"><span className="ritual-index">02 / RENEW</span><span className="ritual-symbol" aria-hidden="true">✳</span><h3>Find your glow.</h3><p>Discover facials & skin rituals</p><span className="ritual-arrow" aria-hidden="true">↗</span></Link>
        <Link to="/packages" className="ritual-card"><span className="ritual-index">03 / REPEAT</span><span className="ritual-symbol" aria-hidden="true">∞</span><h3>Make it a ritual.</h3><p>Explore wellness packages</p><span className="ritual-arrow" aria-hidden="true">↗</span></Link>
      </section>

      <FeaturedSpas key={user?.id ?? 'guest'} userId={user?.id} />
    </div>
  );
};

export default Home;
