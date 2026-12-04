// Static hosting must send these client-side routes to the private app shell.
const paths = new Set([
  '/about',
  '/contact',
  '/discover',
  '/admin/city-discovery',
  '/admin/listing-claims',
  '/admin/spa-leads',
  '/admin/featured-spas',
  '/admin/google-data',
  '/admin/payouts',
  '/admin/users',
  '/admin/bookings',
  '/admin/dashboard',
  '/admin/reviews',
  '/admin/audit',
  '/admin/integrations',
  '/admin/deployment-status',
  '/admin/broadcasts',
  '/me/saved',
  '/staff/media',
  '/packages',
  '/me/packages',
  '/spas',
  '/auth/login',
  '/auth/register',
  '/auth/otp',
  '/auth/email-link',
  '/auth/password',
  '/auth/social/callback',
  '/me/bookings',
  '/me/settings',
  '/support',
  '/admin/support',
  '/admin/contact-messages',
  '/gift-cards',
  '/admin/gift-cards',
  '/privacy',
  '/terms',
  '/refund-policy',
  '/faq',
  '/partners',
  '/corporate-wellness',
  '/offers',
  '/cities',
  '/treatments'
]);
export function isAppRoute(value: string) {
  const path = value.replace(/\/+$/, '');
  return (
    paths.has(path) ||
    /^\/s\/\d+(\/[a-z0-9-]+)?$/.test(path) ||
    /^\/admin\/users\/\d+$/.test(path) ||
    /^\/discover\/places\/[^/]+$/.test(path) ||
    /^\/(booking|owner)(\/|$)/.test(path) ||
    /^\/(spas|features|b)\/[^/]+$/.test(path) ||
    /^\/(cities|treatments)\/[a-z-]{2,40}$/.test(path)
  );
}
