import NotificationBell from './NotificationBell';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { isStaff, isAdmin, ownsSpas, isDeskStaff } from '../../auth/roles';
const FeatureMenu = lazy(() => import('./FeatureMenu'));
import Button from '../common/Button';

const Navbar = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [location.key]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const signOut = () => {
    logout();
    navigate('/');
  };
  return (
    <header
      className="site-header sticky top-0 z-30"
      data-scrolled={scrolled}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        const expanded = event.currentTarget.querySelector<HTMLDetailsElement>('details[open]');
        if (expanded) {
          expanded.open = false;
          expanded.querySelector('summary')?.focus();
        } else if (open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className="nav-shell mx-auto flex max-w-6xl items-center justify-between gap-3 px-4">
        <Link to="/" className="brand flex items-center gap-2.5 text-lg font-semibold text-primary-900">
          <span className="brand-mark inline-flex h-10 w-10 items-center justify-center font-bold">n.</span>
          <span>
            Nirvana <span className="brand-soft">Wellness</span>
          </span>
        </Link>
        <button
          ref={toggle}
          className="nav-toggle"
          type="button"
          aria-controls="site-navigation"
          aria-expanded={open}
          onClick={(event) => {
            event.currentTarget.focus();
            setOpen((value) => !value);
          }}
        >
          <span aria-hidden="true" className="hamburger">
            <i />
            <i />
            <i />
          </span>
          {open ? 'Close menu' : 'Menu'}
        </button>
        <div className="nav-panel" data-open={open}>
          <nav
            aria-label="Main navigation"
            id="site-navigation"
            data-expanded={open}
            onClick={(e) => {
              if ((e.target as Element).closest('a')) setOpen(false);
            }}
            className="main-nav"
          >
            <div className="nav-links">
              <NavLink to="/" end>Home</NavLink>
              <NavLink to="/spas">Browse Spas</NavLink>
              <NavLink to="/treatments">Services</NavLink>
              <NavLink to="/packages">Packages</NavLink>
              <NavLink to="/discover">Discover nearby</NavLink>
              {/* Admin-only accounts own no spa: their tools are in the Admin menu instead. */}
              {!(isAdmin(user?.roles) && !ownsSpas(user?.roles)) && (
                <NavLink to={isStaff(user?.roles) || isDeskStaff(user?.roles) ? '/owner' : '/partners'}>
                  {isStaff(user?.roles) ? 'Owner dashboard' : isDeskStaff(user?.roles) ? 'Front desk' : 'For spa owners'}
                </NavLink>
              )}
            </div>
            <div className="nav-account">
              {user ? (
                <>
                  <NotificationBell />
                  <Suspense fallback={null}>
                    <FeatureMenu onLogout={signOut} />
                  </Suspense>
                </>
              ) : (
                <>
                  <Button variant="ghost" as={Link} to="/auth/login">
                    Login
                  </Button>
                  <Button as={Link} to="/auth/register">
                    Sign up
                  </Button>
                </>
              )}
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
};

export default Navbar;
