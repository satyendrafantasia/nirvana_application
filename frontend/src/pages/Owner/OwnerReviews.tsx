import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { Stars } from '../../components/reviews/RateVisit';

export type SpaReview = {
  id: number;
  rating: number;
  title?: string;
  text?: string;
  reviewerName?: string;
  createdAt?: string;
  isVisible?: boolean;
  replyText?: string;
  replyAt?: string;
};
type ReviewPage = { page: { content: SpaReview[]; page: number; totalPages: number; totalElements: number } };

const day = (value?: string) => (value ? new Date(value).toLocaleDateString() : '');

/** One guest review, with the spa's public reply (or a box to write one). */
export function ReviewReply({ spaId, review }: { spaId: string; review: SpaReview }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(review.replyText ?? '');
  const save = useMutation({
    mutationFn: async (reply: string) =>
      (await client.put<SpaReview>(`/api/owner/spas/${spaId}/reviews/${review.id}/reply`, { text: reply })).data,
    onSuccess: () => {
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ['owner-reviews', spaId] });
    }
  });
  return (
    <article className="card space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Stars rating={review.rating} />
        <span className="font-medium">{review.reviewerName || 'Guest'}</span>
        <span className="text-slate-500">{day(review.createdAt)}</span>
        {review.isVisible === false && <span className="text-rose-700">Hidden from the spa page</span>}
      </div>
      {review.title && <p className="font-semibold">{review.title}</p>}
      {review.text ? (
        <p className="whitespace-pre-line break-words">{review.text}</p>
      ) : (
        <p className="text-slate-500">No written comments, only a rating.</p>
      )}
      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(text);
          }}
        >
          <label className="block space-y-1">
            <span className="text-sm">Your public reply</span>
            <textarea
              className="w-full rounded-xl border px-3 py-2"
              rows={3}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || !text.trim()}>Post reply</Button>
            <Button type="button" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : review.replyText ? (
        <div className="border-l-4 border-primary-200 pl-3 space-y-1">
          <p className="text-sm font-medium">Your reply · {day(review.replyAt)}</p>
          <p className="whitespace-pre-line break-words">{review.replyText}</p>
          <div className="flex flex-wrap gap-3 text-sm">
            <button type="button" className="underline" onClick={() => setEditing(true)}>Edit reply</button>
            <button type="button" className="underline" disabled={save.isPending}
              onClick={() => window.confirm('Remove your reply from the spa page?') && save.mutate('')}>
              Remove reply
            </button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => setEditing(true)}>Reply</Button>
      )}
      {save.isError && <p role="alert" className="text-rose-700">{errorMessage(save.error)}</p>}
    </article>
  );
}

/** The owner's Reviews tab: what guests said after their visits, newest first. */
export default function OwnerReviews({ spaId }: { spaId: string }) {
  const [page, setPage] = useState(0);
  const reviews = useQuery({
    queryKey: ['owner-reviews', spaId, page],
    enabled: !!spaId,
    queryFn: async () =>
      (await client.get<ReviewPage>(`/api/owner/spas/${spaId}/reviews`, { params: { page, size: 20 } })).data.page
  });
  const list = reviews.data?.content ?? [];
  const unanswered = list.filter((r) => !r.replyText).length;
  return (
    <section className="space-y-4" aria-labelledby="owner-reviews">
      <div>
        <h2 id="owner-reviews" className="text-2xl font-semibold">Guest reviews</h2>
        <p className="text-slate-600">
          Guests are asked to rate their visit a couple of hours after you mark it completed. Replies show under the
          review on your spa page.
        </p>
      </div>
      {reviews.isPending && <p role="status">Loading reviews…</p>}
      {reviews.isError && <p role="alert" className="text-rose-700">{errorMessage(reviews.error)}</p>}
      {reviews.data && (
        <p className="text-sm text-slate-600">
          {reviews.data.totalElements} review{reviews.data.totalElements === 1 ? '' : 's'}
          {unanswered > 0 && ` · ${unanswered} on this page without a reply`}
        </p>
      )}
      {reviews.data && list.length === 0 && (
        <p className="card p-6 text-slate-600">No reviews yet. Mark visits as completed so guests are asked for one.</p>
      )}
      <div className="space-y-3">
        {list.map((r) => <ReviewReply key={r.id} spaId={spaId} review={r} />)}
      </div>
      {reviews.data && reviews.data.totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-sm">Page {page + 1} of {reviews.data.totalPages}</span>
          <Button variant="secondary" disabled={page + 1 >= reviews.data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </section>
  );
}
