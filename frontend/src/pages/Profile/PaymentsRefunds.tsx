import { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { getUserBookings } from '../../api/bookingApi';
import { BookingSummary } from '../../types/booking';
import Button from '../../components/common/Button';
import InvoiceLinks from './InvoiceLinks';

type Timeline = { bookingId: number; bookingReference: string; gateway: string; events: { type: string; detail?: string; occurredAt?: string }[] };
type Refund = { refundId: number; amountCents: number; currency: string; status: string; preferVoucher?: boolean; voucherCode?: string; reason?: string; processedAt?: string };

const money = (cents?: number, currency = 'INR') =>
  cents == null ? '' : new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(cents / 100);
const label = (s?: string) => (s ?? '').replaceAll('_', ' ').toLowerCase();
const missing = (e: unknown) => axios.isAxiosError(e) && e.response?.status === 404;
const OPEN_REFUND = ['REQUESTED', 'PROCESSING', 'REVIEW_REQUIRED', 'FAILED'];

/** What was paid for one booking, its refund, and a way to ask for one. */
export function PaymentDetails({ booking }: { booking: BookingSummary }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [voucher, setVoucher] = useState(false);
  const timeline = useQuery({
    queryKey: ['payment-timeline', booking.id],
    retry: false,
    queryFn: async () => {
      try { return (await client.get<Timeline>(`/api/bookings/${booking.id}/payments/razorpay/timeline`)).data; }
      catch (e) { if (missing(e)) return null; throw e; }
    }
  });
  const refund = useQuery({
    queryKey: ['refund-latest', booking.id],
    retry: false,
    queryFn: async () => {
      try { return (await client.get<Refund>(`/api/bookings/${booking.id}/refunds/latest`)).data; }
      catch (e) { if (missing(e)) return null; throw e; }
    }
  });
  const ask = useMutation({
    mutationFn: () => client.post(`/api/bookings/${booking.id}/refunds`, { reason: reason.trim() || undefined, preferVoucher: voucher }),
    onSuccess: async () => {
      setAsking(false);
      await qc.invalidateQueries({ queryKey: ['refund-latest', booking.id] });
    }
  });
  const r = refund.data;
  const paidOnline = booking.paymentMode === 'ONLINE' && !!timeline.data;
  const canAsk = paidOnline && !['CANCELLED', 'NO_SHOW'].includes(booking.status) && !(r && OPEN_REFUND.includes(r.status));
  return (
    <div className="space-y-3 border-t pt-3">
      {timeline.isPending && <p role="status" className="text-sm">Loading payment details…</p>}
      {timeline.isError && <p role="alert" className="text-sm text-rose-700">{errorMessage(timeline.error)}</p>}
      {timeline.data === null && (
        <p className="text-sm text-slate-600">{booking.paymentMode === 'OFFLINE' ? 'Paid at the spa, not online.' : 'No online payment recorded yet.'}</p>
      )}
      {timeline.data && (
        <ol className="space-y-1 text-sm">
          {timeline.data.events.map((e, i) => (
            <li key={i}><span className="font-medium">{label(e.type)}</span>{e.detail ? ` · ${e.detail}` : ''}{e.occurredAt ? ` · ${new Date(e.occurredAt).toLocaleString()}` : ''}</li>
          ))}
        </ol>
      )}
      {r && (
        <p className="text-sm">
          Refund: <span className="font-medium">{label(r.status)}</span> · {money(r.amountCents, r.currency)}
          {r.voucherCode ? ` · voucher ${r.voucherCode}` : ''}
          {r.status === 'PROCESSING' && ' · money back reaches you in 5–7 working days'}
          {r.reason ? ` · ${r.reason}` : ''}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(booking.invoiceAvailable || (booking.paymentMode === 'OFFLINE' && booking.status === 'COMPLETED')) && <InvoiceLinks bookingId={String(booking.id)} />}
        {canAsk && !asking && <Button variant="secondary" onClick={() => setAsking(true)}>Ask for a refund</Button>}
      </div>
      {asking && (
        <form className="space-y-2 rounded-xl border p-3" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
          <p className="text-sm text-slate-600">
            To cancel an upcoming visit, use <Link className="underline" to="/me/bookings">My appointments</Link> instead: it refunds you under the spa's policy straight away.
            Ask here for anything else, such as a problem during your visit.
          </p>
          <label className="block space-y-1">
            <span className="text-sm">What happened?</span>
            <textarea className="w-full rounded-xl border px-3 py-2" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={voucher} onChange={(e) => setVoucher(e.target.checked)} /> A Nirvana voucher is fine instead of money back
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={!reason.trim() || ask.isPending}>Send request</Button>
            <Button type="button" variant="secondary" onClick={() => setAsking(false)}>Back</Button>
          </div>
          {ask.isError && <p role="alert" className="text-rose-700">{errorMessage(ask.error)}</p>}
        </form>
      )}
      {ask.isSuccess && <p role="status" className="text-sm text-emerald-700">Request sent. Our team will reply within two working days.</p>}
    </div>
  );
}

/** Payments & refunds: what each booking cost, how it was paid, invoices and refunds. */
export default function PaymentsRefunds() {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string>();
  const bookings = useQuery({ queryKey: ['my-bookings', page], queryFn: () => getUserBookings(page) });
  const wallet = useQuery({
    queryKey: ['my-wallet'],
    queryFn: async () => (await client.get<{ currency: string; balance: number }[]>('/api/me/wallet')).data
  });
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <h1 className="text-3xl font-bold">Payments &amp; refunds</h1>
      {wallet.data?.some((w) => w.balance > 0) && (
        <p className="card p-4">Wallet credit: {wallet.data.filter((w) => w.balance > 0).map((w) => money(w.balance, w.currency)).join(', ')}. It's used at your next online checkout.</p>
      )}
      {bookings.isPending && <p role="status">Loading your bookings…</p>}
      {bookings.isError && <p role="alert" className="text-rose-700">{errorMessage(bookings.error)}</p>}
      {bookings.data?.items.length === 0 && <p className="card p-6 text-slate-600">No bookings yet, so nothing has been paid.</p>}
      <ul className="space-y-3">
        {bookings.data?.items.map((b) => (
          <li key={b.id} className="card space-y-2 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">{b.spaName} · {b.service.name}</p>
                <p className="text-sm text-slate-600">
                  {b.reference} · {new Date(b.slot).toLocaleDateString()} · {label(b.status)} · {b.paymentMode === 'OFFLINE' ? 'pay at spa' : 'paid online'}
                  {b.totalCents != null && ` · ${money(b.totalCents, b.currency)}`}
                  {b.refundStatus && !['NONE', 'NOT_REQUESTED'].includes(b.refundStatus) && ` · refund ${label(b.refundStatus)}`}
                </p>
              </div>
              <Button variant="secondary" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? undefined : b.id)}>
                {open === b.id ? 'Hide details' : 'Payment details'}
              </Button>
            </div>
            {open === b.id && <PaymentDetails booking={b} />}
          </li>
        ))}
      </ul>
      {bookings.data && bookings.data.totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Newer</Button>
          <span className="text-sm">Page {page + 1} of {bookings.data.totalPages}</span>
          <Button variant="secondary" disabled={page + 1 >= bookings.data.totalPages} onClick={() => setPage((p) => p + 1)}>Older</Button>
        </div>
      )}
    </div>
  );
}
