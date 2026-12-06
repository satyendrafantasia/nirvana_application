import { showToast } from '../../components/common/Toast';
import CancellationBreakdown from './CancellationBreakdown';
import { Requests } from '../Owner/AppointmentOperations';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { cancelBooking, getCancellationQuote, getUserBookings, getSlots, getTherapistDirectory, rescheduleBooking } from '../../api/bookingApi';
import { payAtSpa, resumePayment } from '../../api/paymentApi';
import client, { errorMessage } from '../../api/client';
import { BookingSummary } from '../../types/booking';
import Button from '../../components/common/Button';
import SlotGrid from '../../components/booking/SlotGrid';
import { replacementTimes } from '../Booking/availableTimes';
import HealthForm from '../../components/health/HealthForm';
import InvoiceLinks from './InvoiceLinks';
import AddToCalendar from '../../components/booking/AddToCalendar';
import BookedAddOnLines from '../../components/booking/BookedAddOnLines';
import MyGroups, { GroupBadge } from './MyGroups';
import BookAgain from '../../components/booking/BookAgain';
import RateVisit, { type MyReview } from '../../components/reviews/RateVisit';
import './MyBookings.css';

const dayLabel = new Intl.DateTimeFormat('en-IN', { day: '2-digit' });
const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const timeLabel = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' });

function AppointmentSummary({ booking, total }: { booking: BookingSummary; total?: string }) {
  const date = new Date(booking.slot);
  const valid = Number.isFinite(date.getTime());
  const duration = booking.service.durationMinutes + (booking.addOns ?? []).reduce((sum, a) => sum + a.extraMinutes, 0);
  const status = booking.status.toLowerCase().replaceAll('_', ' ');
  return (
    <header className="visit-summary">
      {valid ? <time className="visit-date" dateTime={booking.slot} aria-label={date.toLocaleDateString('en-IN', { dateStyle: 'full' })}>
        <span>{monthLabel.format(date)}</span><strong>{dayLabel.format(date)}</strong><small>{date.getFullYear()}</small>
      </time> : <span className="visit-date" aria-hidden="true">—</span>}
      <div className="visit-identity">
        <p className="visit-spa">{booking.spaName}</p>
        <h2 id={'visit-' + booking.id}>{booking.service.name}</h2>
        <p className="visit-time">{valid ? timeLabel.format(date) : 'Time unavailable'} · {duration} minutes</p>
        <GroupBadge bookingId={booking.id} />
      </div>
      <div className="visit-state">
        <span className="visit-status" data-status={booking.status}>{status.charAt(0).toUpperCase() + status.slice(1)}</span>
        {total ? <p className="visit-price"><span>Original Pay at spa total</span><strong>{total}</strong></p> :
          <p className="visit-mode">{booking.paymentMode === 'OFFLINE' ? 'Pay at spa' : 'Online payment'}</p>}
      </div>
    </header>
  );
}

export default function MyBookings() {
  const [page, setPage] = useState(0);
  // The review email links to /me/bookings?review=<booking>, which opens that visit's form.
  const reviewFor = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('review');
  const myReviews = useQuery({
    queryKey: ['my-reviews'],
    queryFn: async () =>
      (await client.get<{ page: { content: MyReview[] } }>('/api/me/reviews', { params: { size: 100 } })).data.page.content
  });
  const reviewOf = (bookingId: string) => myReviews.data?.find((r) => String(r.bookingId) === bookingId);
  const [editing, setEditing] = useState<BookingSummary>();
  const [preference, setPreference] = useState('keep');
  const directory = useQuery({
    queryKey: ['therapist-directory', editing?.spaId, editing?.service.id],
    enabled: !!editing,
    queryFn: () => getTherapistDirectory(editing!.spaId!, editing!.service.id)
  });
  const [date, setDate] = useState('');
  const [target, setTarget] = useState('');
  const [cancel, setCancel] = useState<BookingSummary>();
  const [health, setHealth] = useState<string>();
  const quote = useQuery({
    queryKey: ['cancellation-quote', cancel?.id],
    enabled: !!cancel,
    queryFn: () => getCancellationQuote(cancel!.id)
  });
  const wallet = useQuery({
    queryKey: ['my-wallet'],
    queryFn: async () => (await client.get<{currency: string; balance: number}[]>('/api/me/wallet')).data
  });
  const money = (cents: number, currency: string) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(cents / 100);
  const qc = useQueryClient();
  const bookings = useQuery({
    queryKey: ['my-bookings', page],
    queryFn: () => getUserBookings(page)
  });
  const slots = useQuery({
    queryKey: ['reschedule', editing?.id, date],
    enabled: !!editing && !!date,
    queryFn: () => getSlots(editing!.spaId!, editing!.service.id, date, 1, [],
      (editing!.addOns ?? []).reduce((sum, a) => sum + a.extraMinutes, 0))
  });
  const eligibleSlots = replacementTimes(slots.data || [], preference, editing?.originalPreference);
  const action = useMutation({
    mutationFn: async ({ kind, b }: { kind: string; b: BookingSummary }) => {
      if (kind === 'invoice') {
        const response = await client.get(`/api/bookings/${b.id}/invoice/pdf`, { responseType: 'blob' });
        const url = URL.createObjectURL(response.data);
        const link = document.createElement('a');
        link.href = url;
        link.download = `invoice-${b.reference}.pdf`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else if (kind === 'cancel') {
        if (!quote.data) throw new Error('Review the cancellation amounts first.');
        await cancelBooking(b.id, quote.data);
      }
      else if (kind === 'move') await rescheduleBooking(b.id, target, preference === 'keep' ? undefined : preference);
      else if (kind === 'offline') await payAtSpa(b.id);
      else await resumePayment(b.id);
    },
    onError: (_error, variables) => {
      if (variables.kind === 'cancel') void quote.refetch();
    },
    onSuccess: (_, { kind }) => {
      if (kind === 'cancel') showToast('Appointment cancelled.', 'success');
      if (kind === 'move') showToast('Appointment rescheduled.', 'success');
      if (kind === 'offline') showToast('Payment method updated to pay at spa.', 'success');
      void qc.invalidateQueries({ queryKey: ['my-wallet'] });
      setEditing(undefined);
      setCancel(undefined);
      void qc.invalidateQueries({ queryKey: ['my-bookings'] });
    }
  });
  return (
    <div className="appointments-dashboard">
      <header className="appointments-heading">
        <h1>My appointments</h1>
        <a href="/spas">Browse spas <span aria-hidden="true">↗</span></a>
      </header>
      <Requests/>
      <MyGroups />
      {wallet.data?.map(w => <p key={w.currency}>Wallet credit: {money(w.balance, w.currency)}</p>)}
      {bookings.isLoading && <p role="status">Loading appointments…</p>}
      {(bookings.isError || action.isError) && (
        <p role="alert" className="text-rose-700">
          {errorMessage(bookings.error || action.error)}
        </p>
      )}
      {bookings.isError && <Button onClick={() => void bookings.refetch()}>Retry appointments</Button>}
      {bookings.data?.items.length === 0 && <p>No appointments yet. <a href="/spas" className="underline">Explore spas</a></p>}
      {bookings.data?.items.map((b) => (
        <article className="visit-card" aria-labelledby={'visit-' + b.id} key={b.id}>
          <AppointmentSummary booking={b} total={b.paymentMode === 'OFFLINE' && b.payAtSpaCheckoutCents != null && b.currency
            ? money(b.payAtSpaCheckoutCents, b.currency) : undefined} />
          {b.status === 'CONFIRMED' && <p className="visit-response">{b.spaAcknowledged ? 'Confirmed by the spa' : 'Awaiting a reply from the spa'}</p>}
          {b.status === 'COMPLETED' && b.spaId && <BookAgain booking={b} />}
          {b.status === 'COMPLETED' && myReviews.isSuccess && (
            <RateVisit bookingId={b.id} spaName={b.spaName} review={reviewOf(b.id)} open={reviewFor === String(b.id)} />
          )}
          {b.status === 'PENDING_PAYMENT' && b.paymentMode === 'ONLINE' && (
            <div className="visit-actions">
              <Button disabled={action.isPending} onClick={() => action.mutate({ kind: 'pay', b })}>
                Retry online payment
              </Button>
              <Button variant="secondary" disabled={action.isPending} onClick={() => action.mutate({kind: 'offline', b})}>
                Confirm pay at spa
              </Button>
            </div>
          )}
          <details className="visit-details">
            <summary>
              <span>Booking details</span>
              {b.reference && <small><span className="sr-only">Reference </span>{b.reference}</small>}
              <span className="visit-chevron" aria-hidden="true" />
            </summary>
            <div className="visit-detail-body">
              <p>Payment method · {b.paymentMode === 'OFFLINE' ? 'Pay at spa' : 'Online payment'}</p>
              {b.therapistName && <p>Therapist: {b.therapistName}</p>}
              {b.refundStatus && b.refundStatus !== 'NONE' && <p>Refund: {b.refundStatus.toLowerCase()}</p>}
              <BookedAddOnLines addOns={b.addOns} />
              <div className="visit-actions">
                {(b.invoiceAvailable || (b.paymentMode === 'OFFLINE' && b.status === 'COMPLETED')) && <InvoiceLinks bookingId={b.id} />}
                {(b.invoiceAvailable || (b.status === 'CONFIRMED' && b.paymentMode === 'OFFLINE' && b.payAtSpaCheckoutCents != null)) &&
                  <Button variant="secondary" disabled={action.isPending} onClick={() => action.mutate({kind: 'invoice', b})}>
                    {b.invoiceAvailable ? 'Download invoice PDF' : 'Download pro forma invoice PDF'}
                  </Button>}
                {b.status === 'CONFIRMED' && new Date(b.slot).getTime() > Date.now() && (
                  <AddToCalendar booking={{
                    id: b.id,
                    reference: b.reference,
                    serviceName: b.service.name,
                    spaName: b.spaName,
                    start: b.slot,
                    end: b.endTs,
                    durationMinutes: b.service.durationMinutes
                  }} />
                )}
                {b.status === 'CONFIRMED' && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditing(b);
                      setPreference('keep');
                      setTarget('');
                      setDate('');
                    }}
                  >
                    Reschedule
                  </Button>
                )}
                {['PENDING_PAYMENT', 'CONFIRMED', 'ARRIVED'].includes(b.status) && (
                  <Button variant="secondary" onClick={() => setHealth(health === b.id ? undefined : b.id)}>
                    Health form
                  </Button>
                )}
                {b.canCancel && (
                  <Button variant="ghost" onClick={() => setCancel(b)}>
                    Cancel appointment
                  </Button>
                )}
              </div>
              {health === b.id && <HealthForm bookingId={b.id} onDone={() => setHealth(undefined)} />}
              {cancel?.id === b.id && (
                <div>
                  <p>Cancel this appointment?</p>
                  {quote.isFetching && <p role="status">Checking cancellation terms…</p>}
                  {quote.isError && <p role="alert">{errorMessage(quote.error)}</p>}
                  {quote.data && <CancellationBreakdown quote={quote.data} />}
                  <Button
                    disabled={action.isPending || !quote.data || quote.isError || quote.isFetching}
                    onClick={() => action.mutate({ kind: 'cancel', b })}
                  >
                    Confirm cancellation
                  </Button>
                  <Button variant="ghost" onClick={() => setCancel(undefined)}>
                    Keep appointment
                  </Button>
                </div>
              )}
              {editing?.id === b.id && (
                <div className="space-y-3">
                  <label>
                    New date
                    <input
                      aria-label="New appointment date"
                      type="date"
                      min={new Date().toLocaleDateString('en-CA')}
                      value={date}
                      onChange={(e) => {
                        setDate(e.target.value);
                        setTarget('');
                      }}
                    />
                  </label>
                  <label className="block">Therapist
                    <select value={preference} onChange={e => {setPreference(e.target.value); setTarget('');}}>
                      <option value="keep">Keep original preference</option>
                      <option value="">Any available therapist</option>
                      {directory.data?.named.map(t => <option key={t.id} value={t.id}>{t.name}{t.type && ' · ' + t.type}</option>)}
                      {directory.data?.labels.map(label => <option key={label} value={'type:' + label}>{label}</option>)}
                    </select>
                  </label>
                  {slots.isLoading && <p>Loading times…</p>}
                  {slots.isError && <p role="alert">{errorMessage(slots.error)}</p>}
                  {slots.data && !eligibleSlots.length && <p>No available times for this therapist preference on this date.</p>}
                  {slots.data && (
                    <SlotGrid
                      slots={eligibleSlots}
                      selectedSlot={target}
                      onSelect={(s) => setTarget(s.id)}
                    />
                  )}
                  <Button
                    disabled={!eligibleSlots.some(s => s.id === target) || action.isPending}
                    onClick={() => action.mutate({ kind: 'move', b })}
                  >
                    Confirm new time
                  </Button>
                  <Button variant="ghost" onClick={() => setEditing(undefined)}>
                    Close
                  </Button>
                </div>
              )}
            </div>
          </details>
        </article>
      ))}
      {(page > 0 || (bookings.data?.totalPages ?? 0) > 1) && <nav aria-label="Appointment pages" className="visit-pagination">
        <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <span>Page {page + 1} {bookings.data && `of ${bookings.data.totalPages}`}</span>
        <Button
          variant="secondary" disabled={!bookings.data || page + 1 >= bookings.data.totalPages}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </nav>}
    </div>
  );
}
