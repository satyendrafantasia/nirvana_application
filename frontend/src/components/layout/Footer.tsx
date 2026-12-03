import { Link } from 'react-router-dom';
import { TREATMENTS } from '../../pages/Info/exploreData';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import client from '../../api/client';
import { ProductAttribution, SupportEmailLink } from '../common/CompanyInfo';

export default function Footer() {
  const { user } = useAuth();
  const unread = useQuery({
    queryKey: ['support-unread', user?.id],
    enabled: !!user,
    refetchInterval: 60000,
    queryFn: async () => (await client.get<number>('/api/me/support/unread')).data
  });
  const treatments = TREATMENTS.filter((t) => ['swedish-massage', 'deep-tissue-massage', 'aromatherapy-massage', 'thai-massage', 'facial'].includes(t.slug));
  return (
    <footer className="site-footer">
      <div className="mx-auto max-w-6xl px-4">
        <div className="footer-cta">
          <div>
            <p className="footer-eyebrow">YOUR NEXT RITUAL</p>
            <p className="footer-cta-title">Make time for yourself.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/spas" className="footer-button footer-button-primary">Find a spa <span aria-hidden="true">↗</span></Link>
            <Link to="/packages" className="footer-button">Wellness packages</Link>
          </div>
        </div>

        <div className="footer-grid">
          <div className="footer-brand">
            <Link to="/" className="brand flex items-center gap-2 text-lg font-semibold text-primary-800">
              <span aria-hidden="true" className="brand-mark inline-flex h-10 w-10 items-center justify-center font-bold">n.</span>
              Nirvana Wellness
            </Link>
            <p className="footer-blurb">Discover spa experiences, find your moment, and leave the everyday behind.</p>
            <p className="footer-mail">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" />
              </svg>
              <SupportEmailLink />
            </p>
            <ProductAttribution />
          </div>

          <nav aria-label="Footer" className="footer-columns">
            <div>
              <p className="footer-heading">Explore</p>
              <ul>
                <li><Link to="/spas">Explore spas</Link></li>
                <li><Link to="/packages">Packages</Link></li>
                <li><Link to="/offers">Offers</Link></li>
                <li><Link to="/cities">Spas by city</Link></li>
                <li><Link to="/discover">Discover nearby</Link></li>
                <li><Link to="/gift-cards">Gift cards</Link></li>
              </ul>
            </div>
            <div>
              <p className="footer-heading">Popular treatments</p>
              <ul>
                {treatments.map((t) => (
                  <li key={t.slug}><Link to={`/treatments/${t.slug}`}>{t.name}</Link></li>
                ))}
                <li><Link to="/treatments">All treatments</Link></li>
              </ul>
            </div>
            <div>
              <p className="footer-heading">Help &amp; booking</p>
              <ul>
                <li><Link to="/faq">Help centre</Link></li>
                <li><Link to="/contact">Contact us</Link></li>
                <li>
                  <Link to="/support">
                    Booking support{user && !!unread.data && ` (${unread.data} updated)`}
                  </Link>
                </li>
                <li><Link to="/refund-policy">Cancellations &amp; refunds</Link></li>
                <li><Link to="/terms">Booking terms</Link></li>
                <li><Link to="/privacy">Privacy</Link></li>
              </ul>
            </div>
            <div>
              <p className="footer-heading">Company</p>
              <ul>
                <li><Link to="/about">About</Link></li>
                <li><Link to="/partners">List your spa</Link></li>
                <li><Link to="/corporate-wellness">Corporate wellness</Link></li>
                <li><Link to="/owner/login">Spa owner login</Link></li>
              </ul>
            </div>
          </nav>
        </div>

        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} Bluemantrix Technologies Pvt Ltd</p>
          <p className="flex items-center gap-2"><span aria-hidden="true" className="text-primary-500">✳</span> Time well spent</p>
        </div>
      </div>
    </footer>
  );
}
