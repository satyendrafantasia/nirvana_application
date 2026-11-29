import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../common/Button';

export type MyReview = {
  id: number;
  bookingId: number;
  spaId: number;
  rating: number;
  title?: string;
  text?: string;
  createdAt?: string;
  replyText?: string;
  replyAt?: string;
};

const WORDS = ['', 'Poor', 'Below expectations', 'Good', 'Very good', 'Excellent'];

/** Five large star buttons that work as a radio group. */
export function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div role="radiogroup" aria-label="Your rating" className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} star${n === 1 ? '' : 's'}: ${WORDS[n]}`}
          onClick={() => onChange(n)}
          className={`text-3xl leading-none ${n <= value ? 'text-amber-500' : 'text-slate-300'}`}
        >
          ★
        </button>
      ))}
      {value > 0 && <span className="ml-2 text-sm text-slate-600">{WORDS[value]}</span>}
    </div>
  );
}

export function Stars({ rating }: { rating: number }) {
  return (
    <span aria-label={`${rating} out of 5 stars`} className="text-amber-500">
      {'★'.repeat(rating)}
      <span className="text-slate-300">{'★'.repeat(5 - rating)}</span>
    </span>
  );
}

/**
 * Under a finished visit in My appointments: the guest's rating if they gave one (with the spa's
 * reply), otherwise a short form. `open` starts it expanded, as when arriving from the email.
 */
export default function RateVisit({ bookingId, spaName, review, open = false }: {
  bookingId: number | string;
  spaName?: string;
  review?: MyReview;
  open?: boolean;
}) {
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(open);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const submit = useMutation({
    mutationFn: async () =>
      (await client.post<MyReview>('/api/reviews', { bookingId: Number(bookingId), rating, text: text.trim() || undefined })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['my-reviews'] })
  });
  const saved = review ?? submit.data;

  if (saved)
    return (
      <section className="rounded-xl bg-slate-50 p-3 space-y-1" aria-label="Your review">
        <p>
          You rated this visit <Stars rating={saved.rating} />
        </p>
        {saved.text && <p className="whitespace-pre-line break-words text-slate-700">{saved.text}</p>}
        {submit.isSuccess && <p role="status" className="text-emerald-700">Thank you! Your review is on the spa's page.</p>}
        {saved.replyText && (
          <div className="border-l-4 border-primary-200 pl-3">
            <p className="text-sm font-medium">Reply from {spaName || 'the spa'}</p>
            <p className="whitespace-pre-line break-words text-slate-700">{saved.replyText}</p>
          </div>
        )}
      </section>
    );

  if (!expanded)
    return (
      <Button variant="secondary" onClick={() => setExpanded(true)}>
        Rate your visit
      </Button>
    );

  return (
    <form
      id={`rate-${bookingId}`}
      className="rounded-xl border p-4 space-y-3"
      aria-label={`Rate your visit to ${spaName || 'the spa'}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (rating) submit.mutate();
      }}
    >
      <p className="font-semibold">How was your visit{spaName ? ` to ${spaName}` : ''}?</p>
      <StarPicker value={rating} onChange={setRating} />
      <label className="block space-y-1">
        <span className="text-sm">Tell other guests about it (optional)</span>
        <textarea
          className="w-full rounded-xl border px-3 py-2"
          rows={3}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What did you have, and what stood out?"
        />
      </label>
      <p className="text-xs text-slate-500">Shown on the spa's page with your first name and last initial.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!rating || submit.isPending}>
          {submit.isPending ? 'Sending…' : 'Post review'}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setExpanded(false)}>
          Not now
        </Button>
      </div>
      {submit.isError && (
        <p role="alert" className="text-rose-700">
          {errorMessage(submit.error)}
        </p>
      )}
    </form>
  );
}
