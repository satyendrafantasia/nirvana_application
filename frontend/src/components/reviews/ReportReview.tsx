import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { useAuth } from '../../hooks/useAuth';

/** "Report" under a guest review: signed-in visitors flag it for the support team to check. */
export default function ReportReview({ reviewId }: { reviewId: number }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const report = useMutation({
    mutationFn: () => client.post(`/api/reviews/${reviewId}/report`, { reason: reason.trim() || undefined })
  });
  if (!user) return null;
  if (report.isSuccess) return <span role="status" className="text-xs text-slate-600">Reported. Our team will take a look.</span>;
  if (!open)
    return <button type="button" className="text-xs underline text-slate-600" onClick={() => setOpen(true)}>Report</button>;
  return (
    <form className="flex flex-wrap items-center gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}>
      <input className="min-w-0 flex-1 rounded-lg border px-2 py-1" aria-label="What's wrong with this review?" maxLength={300}
        placeholder="What's wrong with it? (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <button type="submit" className="underline" disabled={report.isPending}>Send report</button>
      <button type="button" className="underline" onClick={() => setOpen(false)}>Cancel</button>
      {report.isError && <span role="alert" className="text-rose-700">{errorMessage(report.error)}</span>}
    </form>
  );
}
