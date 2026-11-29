export const isAdmin = (roles: string[] = []) =>
  roles.some((r) => ['ROLE_ADMIN', 'ROLE_PLATFORM_ADMIN'].includes(r));
/** Runs a spa: an owner or manager, as opposed to a platform admin. */
export const ownsSpas = (roles: string[] = []) =>
  roles.some((r) => ['ROLE_SPA_OWNER', 'ROLE_SPA_MANAGER', 'ROLE_Spa_MANAGER'].includes(r));
export const isStaff = (roles: string[] = []) => isAdmin(roles) || ownsSpas(roles);
/** Platform support: bookings and guests at every spa, the inbox and reviews; no money or roles. */
export const isSupport = (roles: string[] = []) => isAdmin(roles) || roles.includes('ROLE_SUPPORT');
/** Platform finance: refunds, payouts and exports. */
export const isFinance = (roles: string[] = []) => isAdmin(roles) || roles.includes('ROLE_FINANCE');
/** Anyone on the platform team. */
export const isOps = (roles: string[] = []) => isSupport(roles) || isFinance(roles);
/** Front-desk staff an owner added to their spa: the day's desk work only. */
export const isDeskStaff = (roles: string[] = []) => roles.includes('ROLE_SPA_STAFF');
export const canOpen = (access: string, roles: string[] = []) =>
  access === 'admin' ? isAdmin(roles) : access === 'staff' ? isStaff(roles) : true;
