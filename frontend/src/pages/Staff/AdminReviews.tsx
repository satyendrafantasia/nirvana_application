import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { Stars } from '../../components/reviews/RateVisit';
import { useAuth } from '../../hooks/useAuth';
import { isSupport } from '../../auth/roles';

export type ModeratedReview = {
  id: number;
  spaId: number;
  spaName: string;
  bookingId: number;
  guest?: string;
  rating: number;
  title?: string;
  text?: string;
  replyText?: string;
  visible: boolean;
  reports: number;
  reportReasons?: string;
  moderationReason?: string;
  createdAt?: string;
};
type Page = { items: ModeratedReview[]; total: number; page: number; pages: number };

const FILTERS: [string, string][] = [['REPORTED', 'Reported'], ['HIDDEN', 'Hidden'], ['ALL', 'All reviews']];

/** One review with the reports against it and the hide/restore decision. */
export function ModerationCard({ review }: { review: ModeratedReview }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const decide = useMutation({
    mutationFn: () => client.put(`/api/admin/reviews/${review.id}/visibility`, { visible: !review.visible, reason: reason.trim() }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-reviews'] })
  });
  return (
    <article className="card space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Stars rating={review.rating} />
        <span className="font-medium">{review.guest || 'Guest'}</span>
        <span>about</span>
        <Link className="underline" to={`/spas/${review.spaId}`}>{review.spaName}</Link>
        {!review.visible && <span className="rounded bg-rose-50 px-2 text-rose-700">Hidden</span>}
        {review.reports > 0 && <span className="rounded bg-amber-50 px-2 text-amber-800">{review.reports} report{review.reports === 1 ? '' : 's'}</span>}
      </div>
      {review.title && <p className="font-semibold">{review.title}</p>}
      <p className="whitespace-pre-line break-words">{review.text || <span className="text-slate-500">Only a rating.</span>}</p>
      {review.reportReasons && <p className="text-sm text-amber-800">Reported for: {review.reportReasons}</p>}
      {review.moderationReason && <p className="text-sm text-slate-600">Last decision: {review.moderationReason}</p>}
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); decide.mutate(); }}>
        <input className="min-w-0 flex-1 rounded-xl border px-3 py-2" aria-label="Reason for the decision" maxLength={500}
          placeholder={review.visible ? 'Why hide it? (kept in the admin log)' : 'Why restore it?'} value={reason}
          onChange={(e) => setReason(e.target.value)} />
        <Button type="submit" variant={review.visible ? 'primary' : 'secondary'} disabled={!reason.trim() || decide.isPending}>
          {review.visible ? 'Hide review' : 'Restore review'}
        </Button>
      </form>
      {decide.isError && <p role="alert" className="text-rose-700">{errorMessage(decide.error)}</p>}
    </article>
  );
}

/** Admin › Reviews: reports from guests, and every review that was hidden. */
export default function AdminReviews() {
  const { user } = useAuth();
  const allowed = isSupport(user?.roles);
  const [filter, setFilter] = useState('REPORTED');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const list = useQuery({
    queryKey: ['admin-reviews', filter, q, page],
    enabled: allowed,
    queryFn: async () => (await client.get<Page>('/api/admin/reviews', { params: { filter, q: q || undefined, page } })).data
  });
  if (!allowed) return <div className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Support access required</h1></div>;
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Reviews</h1>
        <p className="text-slate-600">Hide reviews that break the rules (abuse, personal details, not about a visit). A hidden review leaves the spa page and its rating.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={filter === v} onClick={() => { setFilter(v); setPage(0); }}
            className={`rounded-xl border px-4 py-2 ${filter === v ? 'bg-primary-700 text-white' : 'bg-white'}`}>{text}</button>
        ))}
        <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); setPage(0); }}>
          <input className="min-w-0 flex-1 rounded-xl border px-3 py-2" aria-label="Search reviews" placeholder="Spa name or words in the review"
            value={typed} onChange={(e) => setTyped(e.target.value)} />
          <Button type="submit">Search</Button>
        </form>
      </div>
      {list.isPending && <p role="status">Loading reviews…</p>}
      {list.isError && <p role="alert" className="text-rose-700">{errorMessage(list.error)}</p>}
      {list.data?.items.length === 0 && <p className="card p-6 text-slate-600">{filter === 'REPORTED' ? 'No reported reviews. Nothing to check.' : 'No reviews here.'}</p>}
      <div className="space-y-3">{list.data?.items.map((r) => <ModerationCard key={r.id} review={r} />)}</div>
      {list.data && list.data.pages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-sm">Page {page + 1} of {list.data.pages}</span>
          <Button variant="secondary" disabled={page + 1 >= list.data.pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
