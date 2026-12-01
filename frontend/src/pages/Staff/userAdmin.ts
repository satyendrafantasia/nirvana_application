/** Shapes and wording shared by the admin users list and the user detail page. */
export type Account = {
  id: number;
  username?: string;
  name?: string;
  email?: string;
  emailVerified?: boolean;
  phone?: string;
  phoneVerified?: boolean;
  roles: string[];
  active: boolean;
  mfaRequired: boolean;
  lastLoginAt?: string;
  createdAt?: string;
  erased: boolean;
};

export type UserPage = { items: Account[]; total: number; page: number; pages: number };

export type UserActivity = {
  activeSessions: number;
  sessionsEndedAt?: string;
  spas: { id: number; name: string; city?: string; active: boolean; relation: 'OWNER' | 'FRONT_DESK' }[];
  packages: {
    id: number;
    kind: 'PLATFORM' | 'SPA';
    name?: string;
    spaName?: string;
    status: string;
    paymentStatus?: string;
    remainingSessions?: number;
    totalSessions?: number;
    purchasedAt?: string;
    expiresAt?: string;
  }[];
  payments: {
    id: number;
    bookingId: number;
    bookingReference?: string;
    status: string;
    amountCents: number;
    refundedCents: number;
    currency: string;
    method?: string;
    createdAt?: string;
  }[];
};

export type AuditEntry = {
  id: number;
  at?: string;
  action?: string;
  type: string;
  actorId?: number;
  actor?: string;
  reason?: string;
  before?: string;
  after?: string;
};

export const ROLE_LABELS: Record<string, string> = {
  ROLE_USER: 'Customer',
  ROLE_SPA_OWNER: 'Spa owner',
  ROLE_SPA_MANAGER: 'Spa manager',
  ROLE_SPA_STAFF: 'Front-desk staff',
  ROLE_SUPPORT: 'Support',
  ROLE_FINANCE: 'Finance',
  ROLE_ADMIN: 'Admin',
  ROLE_PLATFORM_ADMIN: 'Platform admin'
};
export const ADMIN_ROLES = ['ROLE_ADMIN', 'ROLE_PLATFORM_ADMIN'];

export const roleLabel = (role: string) => ROLE_LABELS[role] ?? role.replace(/^ROLE_/, '').replaceAll('_', ' ').toLowerCase();
export const displayName = (a: Pick<Account, 'id' | 'name' | 'username'>) => a.name?.trim() || a.username || `Account ${a.id}`;

export type Status = 'active' | 'suspended' | 'erased';
export const statusOf = (a: Pick<Account, 'active' | 'erased'>): Status => (a.erased ? 'erased' : a.active ? 'active' : 'suspended');
export const STATUS_LABELS: Record<Status, string> = { active: 'Active', suspended: 'Suspended', erased: 'Erased' };
export const STATUS_STYLES: Record<Status, string> = {
  active: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  suspended: 'bg-rose-50 text-rose-800 ring-rose-200',
  erased: 'bg-slate-100 text-slate-700 ring-slate-200'
};

export const SORTS = [
  { value: 'createdAt:desc', label: 'Newest sign-ups' },
  { value: 'createdAt:asc', label: 'Oldest sign-ups' },
  { value: 'lastLoginAt:desc', label: 'Recently signed in' },
  { value: 'name:asc', label: 'Name A–Z' },
  { value: 'email:asc', label: 'Email A–Z' }
] as const;

export const AUDIT_LABELS: Record<string, string> = {
  SUSPENDED: 'Suspended',
  REACTIVATED: 'Reactivated',
  ROLES_CHANGED: 'Roles changed',
  SIGNED_OUT_EVERYWHERE: 'Signed out everywhere',
  PASSWORD_SET: 'Password set',
  CONTACT_CHANGED: 'Contact details changed',
  CONTACT_MOVED: 'Contact moved to another account'
};

export const formatDate = (value?: string) =>
  value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const formatDateTime = (value?: string, empty = 'Never') =>
  value
    ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : empty;
export const money = (cents = 0, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR' }).format(cents / 100);
export const words = (value?: string) => (value ? value.replaceAll('_', ' ').toLowerCase() : '—');

/** Roles added and removed between two lists, for the confirm dialog and the audit view. */
export function roleChanges(before: string[], after: string[]) {
  return {
    added: after.filter((r) => !before.includes(r)),
    removed: before.filter((r) => !after.includes(r))
  };
}
