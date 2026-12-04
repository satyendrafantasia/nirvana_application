import { NavLink } from 'react-router-dom';
import { isAdmin, isFinance, isOps, isSupport } from '../../auth/roles';
import { useAuth } from '../../hooks/useAuth';

/**
 * The account menu: only what a guest manages about themselves. Other customer pages stay
 * reachable where they belong: maps and nearby search under "Discover nearby", availability in
 * the booking flow, package history in My Packages and corporate benefits in Account details.
 */
export const ACCOUNT_MENU: { to: string; label: string }[] = [
  { to: '/me/settings', label: 'Profile, points & referrals' },
  { to: '/me/saved', label: 'Saved spas' },
  { to: '/gift-cards', label: 'Gift cards' },
  { to: '/features/notifications', label: 'Notifications' },
  { to: '/support', label: 'Help & messages' },
  { to: '/features/payments', label: 'Payments & refunds' },
  { to: '/features/reviews', label: 'My reviews' },
  { to: '/features/privacy', label: 'Privacy & data' }
];

/**
 * One admin menu, grouped by job. It replaces the separate "Manage spa" and "Administration"
 * menus and the loose "Import cities" and "Listing claims" links in the top bar.
 */
type Need = 'admin' | 'support' | 'finance' | 'ops';
export const ADMIN_MENU: { group: string; items: { to: string; label: string; need?: Need }[] }[] = [
  {
    group: 'Review',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', need: 'ops' },
      { to: '/admin/bookings', label: 'All bookings', need: 'ops' },
      { to: '/admin/reviews', label: 'Reviews', need: 'support' },
      { to: '/admin/spa-leads', label: 'Spa leads' },
      { to: '/admin/listing-claims', label: 'Listing claims' },
      { to: '/admin/support', label: 'Support inbox', need: 'support' },
      { to: '/admin/contact-messages', label: 'Contact messages', need: 'support' },
      { to: '/features/administration', label: 'Approvals, refunds & support' }
    ]
  },
  {
    group: 'Spas',
    items: [
      // The owner dashboard, for any spa: admins pick the spa at the top of it.
      { to: '/owner', label: 'Owner dashboard (any spa)' },
      { to: '/admin/featured-spas', label: 'Featured spas' },
      { to: '/features/spa-management', label: 'Spa profiles' },
      { to: '/features/spa-settings', label: 'Spa settings & hours' },
      { to: '/features/calendar', label: 'Booking calendar' },
      { to: '/features/analytics', label: 'Analytics' },
      { to: '/staff/media', label: 'Photos & media' },
      { to: '/admin/city-discovery', label: 'Import cities from Google' },
      { to: '/admin/google-data', label: 'Google data collector' }
    ]
  },
  {
    group: 'Business',
    items: [
      { to: '/features/corporates', label: 'Corporate partners' },
      { to: '/admin/payouts', label: 'Spa payouts', need: 'finance' },
      { to: '/admin/broadcasts', label: 'Broadcast to spas' },
      { to: '/features/coupons', label: 'Coupons' },
      { to: '/admin/gift-cards', label: 'Gift cards' },
      { to: '/features/content', label: 'Help content & notifications' }
    ]
  },
  {
    group: 'Tools',
    items: [
      { to: '/admin/users', label: 'Users', need: 'support' },
      { to: '/admin/audit', label: 'Audit log' },
      { to: '/admin/deployment-status', label: 'Deployment status', need: 'admin' },
      { to: '/admin/integrations', label: 'Integrations' },
      { to: '/features/files', label: 'Stored files' }
    ]
  }
];

/** Items without a need are for full admins. */
export const canSee = (need: Need | undefined, roles: string[] = []) =>
  need === 'ops' ? isOps(roles) : need === 'support' ? isSupport(roles) : need === 'finance' ? isFinance(roles) : isAdmin(roles);

const itemClass = ({ isActive }: { isActive: boolean }) => `nav-menu-item${isActive ? ' is-active' : ''}`;
const close = (e: React.MouseEvent<HTMLElement>) =>
  e.currentTarget.closest('details')?.removeAttribute('open');

function Chevron() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="nav-chevron" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="m6 8 4 4 4-4" />
    </svg>
  );
}

function Menu({ label, className = '', children }: { label: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <details name="nirvana-navigation" className={`nav-menu ${className}`}>
      <summary>{label}<Chevron /></summary>
      <div className="nav-menu-panel">{children}</div>
    </details>
  );
}

/** The signed-in guest's own menu, with their visits first and sign-out last. */
export default function FeatureMenu({ onLogout }: { onLogout?: () => void }) {
  const { user } = useAuth();
  if (!user) return null;
  const initial = (user.firstName?.trim()[0] || user.email?.trim()[0] || '?').toUpperCase();
  return (
    <>
      {/* Spa owners manage everything from the Owner dashboard; this menu is for admins working across spas. */}
      {isOps(user.roles) && (
        <Menu label={<span>Admin</span>} className="nav-menu-wide">
          {ADMIN_MENU.map(({ group, items: all }) => ({ group, items: all.filter((i) => canSee(i.need, user.roles)) }))
            .filter((g) => g.items.length > 0).map(({ group, items }) => (
            <div key={group} className="nav-menu-group">
              <p className="nav-menu-heading">{group}</p>
              {items.map((item) => (
                <NavLink key={item.to} to={item.to} onClick={close} className={itemClass}>
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </Menu>
      )}
      <Menu className="nav-menu-account" label={<>
        <span aria-hidden="true" className="nav-avatar">{initial}</span>
        <span className="nav-account-name">Hi, {user.firstName}</span>
        <span className="sr-only"> My account</span>
      </>}>
        <div className="nav-menu-profile">
          <span aria-hidden="true" className="nav-avatar nav-avatar-lg">{initial}</span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-primary-900">{user.firstName} {user.lastName}</p>
            {user.email && <p className="truncate text-xs text-slate-500">{user.email}</p>}
          </div>
        </div>
        <div className="nav-menu-group">
          <NavLink to="/me/bookings" onClick={close} className={itemClass}>My Bookings</NavLink>
          <NavLink to="/me/packages" onClick={close} className={itemClass}>My Packages</NavLink>
        </div>
        <div className="nav-menu-group">
          {ACCOUNT_MENU.map((item) => (
            <NavLink key={item.to} to={item.to} onClick={close} className={itemClass}>
              {item.label}
            </NavLink>
          ))}
        </div>
        {onLogout && (
          <div className="nav-menu-group">
            <button type="button" className="nav-menu-item nav-logout" onClick={(e) => { close(e); onLogout(); }}>
              Logout
            </button>
          </div>
        )}
      </Menu>
    </>
  );
}
