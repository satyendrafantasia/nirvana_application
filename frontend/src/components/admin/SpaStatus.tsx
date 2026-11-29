import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin } from '../../auth/roles';

type Status = {
  id: number;
  name: string;
  city?: string;
  active: boolean;
  verified: boolean;
  kycStatus?: string;
  suspendedAt?: string;
  suspensionReason?: string;
  suspendedBy?: string;
  openBookings: number;
};
type Analytics = { completedBookings?: number; cancelledBookings?: number; upcomingBookings?: number; grossRevenueCents?: number; averageRating?: number };

const inr = (c = 0) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(c / 100);

/** One spa at a glance for the platform team: live or not, its totals, and (for admins) suspend or restore. */
export default function SpaStatus({ spaId }: { spaId: number }) {
  const { user } = useAuth();
  const admin = isAdmin(user?.roles);
  const qc = useQueryClient();
  const [mode, setMode] = useState(false);
  const [reason, setReason] = useState('');
  const status = useQuery({
    queryKey: ['spa-status', spaId],
    queryFn: async () => (await client.get<Status>(`/api/admin/spa-status/${spaId}`)).data
  });
  const totals = useQuery({
    queryKey: ['spa-analytics', spaId],
    enabled: admin,
    queryFn: async () => (await client.get<Analytics>(`/api/admin/analytics/spa/${spaId}`)).data
  });
  const change = useMutation({
    mutationFn: async (suspended: boolean) =>
      (await client.put<Status>(`/api/admin/spa-status/${spaId}`, { suspended, reason: reason.trim() })).data,
    onSuccess: (s) => {
      qc.setQueryData(['spa-status', spaId], s);
      setMode(false);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['admin-booking-spas'] });
    }
  });
  const s = status.data;
  if (!s) return status.isError ? <p role="alert" className="text-rose-700">{errorMessage(status.error)}</p> : null;
  const suspended = !!s.suspendedAt;
  return (
    <section className="card space-y-2 p-4" aria-label={`${s.name} status`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <span className="font-semibold">{s.name}</span>{s.city ? `, ${s.city}` : ''} ·{' '}
          {suspended ? <span className="text-rose-700">Suspended</span> : s.active && s.verified ? <span className="text-emerald-700">Live</span> : <span>Not live (KYC {String(s.kycStatus ?? 'pending').toLowerCase()})</span>}
          {' · '}{s.openBookings} open booking{s.openBookings === 1 ? '' : 's'}
        </p>
        {admin && !mode && (
          <Button variant="secondary" onClick={() => setMode(true)}>{suspended ? 'Put back live' : 'Suspend spa'}</Button>
        )}
      </div>
      {suspended && <p className="text-sm text-rose-700">Suspended {new Date(s.suspendedAt!).toLocaleString()}{s.suspendedBy ? ` by ${s.suspendedBy}` : ''}: {s.suspensionReason}</p>}
      {totals.data && (
        <p className="text-sm text-slate-600">
          All time: {totals.data.completedBookings ?? 0} completed · {totals.data.cancelledBookings ?? 0} cancelled · {totals.data.upcomingBookings ?? 0} upcoming · {inr(totals.data.grossRevenueCents)} earned
        </p>
      )}
      {mode && (
        <form className="space-y-2 rounded-xl border p-3" onSubmit={(e) => { e.preventDefault(); change.mutate(!suspended); }}>
          <p className="text-sm">{suspended
            ? 'The spa shows on the site again and takes new bookings.'
            : `The spa leaves the site and stops taking new bookings. Its ${s.openBookings} open booking${s.openBookings === 1 ? '' : 's'} stay as they are; cancel them separately if needed.`}</p>
          <input className="w-full rounded-xl border px-3 py-2" aria-label="Reason" maxLength={500} placeholder="Reason (kept in the audit log)"
            value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" disabled={!reason.trim() || change.isPending}>{suspended ? 'Put back live' : 'Suspend'}</Button>
            <Button type="button" variant="secondary" onClick={() => setMode(false)}>Back</Button>
          </div>
          {change.isError && <p role="alert" className="text-rose-700">{errorMessage(change.error)}</p>}
        </form>
      )}
    </section>
  );
}
