import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { getUserBookings } from '../../api/bookingApi';
import RateVisit, { Stars, type MyReview } from '../../components/reviews/RateVisit';

type Mine = MyReview & { spaName?: string; isVisible?: boolean };

/** My reviews: visits waiting for a rating, and every review written, with the spa's reply. */
export default function MyReviews() {
  const reviews = useQuery({
    queryKey: ['my-reviews'],
    queryFn: async () => (await client.get<{ page: { content: Mine[] } }>('/api/me/reviews', { params: { size: 100 } })).data.page.content
  });
  const bookings = useQuery({ queryKey: ['my-bookings', 0], queryFn: () => getUserBookings(0) });
  const reviewed = new Set((reviews.data ?? []).map((r) => String(r.bookingId)));
  const toRate = (bookings.data?.items ?? []).filter((b) => b.status === 'COMPLETED' && !reviewed.has(String(b.id)));
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <h1 className="text-3xl font-bold">My reviews</h1>
      {(reviews.isError || bookings.isError) && <p role="alert" className="text-rose-700">{errorMessage(reviews.error || bookings.error)}</p>}
      {reviews.isSuccess && toRate.length > 0 && (
        <section className="space-y-3" aria-labelledby="to-rate">
          <h2 id="to-rate" className="text-xl font-semibold">Waiting for your rating</h2>
          {toRate.map((b) => (
            <div key={b.id} className="card space-y-2 p-4">
              <p className="font-medium">{b.spaName} · {b.service.name} · {new Date(b.slot).toLocaleDateString()}</p>
              <RateVisit bookingId={b.id} spaName={b.spaName} />
            </div>
          ))}
        </section>
      )}
      <section className="space-y-3" aria-labelledby="written">
        <h2 id="written" className="text-xl font-semibold">Your reviews</h2>
        {reviews.isPending && <p role="status">Loading…</p>}
        {reviews.data?.length === 0 && (
          <p className="card p-6 text-slate-600">You haven't reviewed a visit yet. After a visit we'll ask how it went.</p>
        )}
        {reviews.data?.map((r) => (
          <article key={r.id} className="card space-y-1 p-4">
            <p className="flex flex-wrap items-center gap-2">
              <Stars rating={r.rating} />
              <Link className="font-medium underline" to={`/spas/${r.spaId}`}>{r.spaName || 'The spa'}</Link>
              {r.createdAt && <span className="text-sm text-slate-600">{new Date(r.createdAt).toLocaleDateString()}</span>}
              {r.isVisible === false && <span className="text-sm text-rose-700">Hidden by our team for breaking the review rules</span>}
            </p>
            {r.text && <p className="whitespace-pre-line break-words text-slate-700">{r.text}</p>}
            {r.replyText && (
              <div className="border-l-4 border-primary-200 pl-3">
                <p className="text-sm font-medium">Reply from {r.spaName || 'the spa'}</p>
                <p className="whitespace-pre-line break-words text-slate-700">{r.replyText}</p>
              </div>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
