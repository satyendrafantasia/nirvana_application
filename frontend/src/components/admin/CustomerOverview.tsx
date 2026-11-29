import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';

type Overview = {
  bookings: { items: { id: number; reference: string; spaName: string; serviceName?: string; status: string; startTs: string }[]; total: number };
  counts: { total: number; completed: number; cancelled: number; noShows: number; upcoming: number };
  money: { paidOnlineCents: number; refundedCents: number };
  refunds: { id: number; bookingId: number; status: string; amountCents: number; currency: string; reason?: string }[];
  reviews: { id: number; spaName: string; rating: number; text?: string; visible: boolean }[];
  support: { id: number; subject?: string; status: string; updatedAt?: string }[];
  wallet: { currency: string; balanceCents: number }[];
  loyaltyPoints: number;
  savedSpas: number;
};

const inr = (c = 0, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(c / 100);
const label = (s: string) => s.replaceAll('_', ' ').toLowerCase();

/** A customer's whole story for support: visits, money, reviews and conversations. */
export default function CustomerOverview({ userId }: { userId: number }) {
  const data = useQuery({
    queryKey: ['customer-overview', userId],
    queryFn: async () => (await client.get<Overview>(`/api/admin/users/${userId}/overview`)).data
  });
  if (data.isPending) return <p role="status">Loading their history…</p>;
  if (data.isError) return <p role="alert" className="text-rose-700">{errorMessage(data.error)}</p>;
  const d = data.data;
  const c = d.counts;
  return (
    <section className="space-y-4" aria-label="Customer history">
      <h3 className="font-semibold">History</h3>
      <p className="text-sm">
        {c.total} booking{Number(c.total) === 1 ? '' : 's'}: {c.completed} completed, {c.upcoming} upcoming, {c.cancelled} cancelled, {c.noShows} no-show{Number(c.noShows) === 1 ? '' : 's'}.
        {' '}Paid online {inr(d.money.paidOnlineCents)}, refunded {inr(d.money.refundedCents)}.
        {' '}{d.loyaltyPoints} points{d.wallet.map((w) => ` · wallet ${inr(w.balanceCents, w.currency)}`).join('')} · {d.savedSpas} saved spa{d.savedSpas === 1 ? '' : 's'}.
      </p>
      {d.bookings.items.length > 0 && (
        <div>
          <p className="text-sm font-medium">Recent bookings</p>
          <ul className="text-sm">
            {d.bookings.items.slice(0, 8).map((b) => (
              <li key={b.id}><Link className="underline" to={`/admin/bookings?q=${encodeURIComponent(b.reference)}`}>{b.reference}</Link> · {b.spaName} · {b.serviceName} · {new Date(b.startTs).toLocaleDateString()} · {label(b.status)}</li>
            ))}
          </ul>
        </div>
      )}
      {d.refunds.length > 0 && (
        <div><p className="text-sm font-medium">Refunds</p>
          <ul className="text-sm">{d.refunds.map((r) => <li key={r.id}>Booking {r.bookingId} · {label(r.status)} · {inr(r.amountCents, r.currency)}{r.reason ? ` · ${r.reason}` : ''}</li>)}</ul>
        </div>
      )}
      {d.reviews.length > 0 && (
        <div><p className="text-sm font-medium">Reviews</p>
          <ul className="text-sm">{d.reviews.map((r) => <li key={r.id}>{'★'.repeat(r.rating)} {r.spaName}{!r.visible && ' (hidden)'}{r.text ? ` · ${r.text.slice(0, 80)}` : ''}</li>)}</ul>
        </div>
      )}
      {d.support.length > 0 && (
        <div><p className="text-sm font-medium">Support</p>
          <ul className="text-sm">{d.support.map((s) => <li key={s.id}><Link className="underline" to="/admin/support">{s.subject || `Case ${s.id}`}</Link> · {label(s.status)}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
