import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

export type SpaWebsiteStatus = {
  configured: boolean; running: boolean; stoppedReason?: string | null; model: string;
  workers: number; busyWorkers: number;
  spasWithWebsite: number; spasDone: number; spasWaiting: number; spasNoInfo: number; spasMismatch: number; spasFailed: number;
  inputTokens: number; outputTokens: number; estimatedUsd: number;
};

const n = (v: number) => new Intl.NumberFormat('en-IN').format(v);

/**
 * Admin › Google data › Spa websites: reads each published spa's own website with Claude and puts the
 * services and prices, memberships, packages, offers and contact details it finds on the spa page.
 */
export default function SpaWebsitePanel({ enabled = true }: { enabled?: boolean }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['google-data', 'websites'],
    enabled,
    queryFn: async () => (await client.get<SpaWebsiteStatus>('/api/admin/google-data/websites')).data,
    refetchInterval: (q) => (q.state.data?.running ? 5_000 : false)
  });
  const act = useMutation({
    mutationFn: async (what: 'start' | 'pause' | 'retry-failed') => (await client.post('/api/admin/google-data/websites/' + what)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['google-data', 'websites'] })
  });

  const s = status.data;
  if (status.isError) return <p role="alert">{errorMessage(status.error)}</p>;
  // Nothing to show until the server answers with the job's status (an older server has no such job).
  if (!s || typeof s.spasWithWebsite !== 'number' || typeof s.estimatedUsd !== 'number') return null;
  const finished = s.spasDone + s.spasNoInfo + s.spasMismatch + s.spasFailed;
  const value = s.spasWithWebsite ? Math.min(100, Math.round((finished / s.spasWithWebsite) * 100)) : 0;
  const perSpa = finished ? s.estimatedUsd / finished : 0;
  return (
    <section className="card space-y-3 p-5" aria-labelledby="spa-websites-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="spa-websites-heading" className="text-lg font-semibold">Spa websites</h2>
          <p className="text-sm text-slate-600">
            Reads each listed spa's own website (the owner's, else the one on Google Maps) and puts its services and prices,
            memberships, packages, offers and contact details on the spa page, marked as from the spa's website. Read
            with {s.model}; spas already read are not read again for two months.
          </p>
          {!s.configured && <p className="text-sm text-amber-700">Set ANTHROPIC_API_KEY on the server to start.</p>}
        </div>
        {s.running
          ? <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('pause')}>Pause websites</Button>
          : <Button variant="secondary" disabled={act.isPending || !s.configured} onClick={() => act.mutate('start')}>Read spa websites</Button>}
      </div>
      <p className="text-sm font-medium">
        {s.running ? `Reading… (${s.busyWorkers} of ${s.workers} at a time)` : 'Stopped'}
        {!s.running && s.stoppedReason ? ` · ${s.stoppedReason}` : ''}
      </p>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Spa websites read"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <div className="h-full rounded-full bg-primary-600" style={{ width: `${value}%` }} />
      </div>
      <p className="text-sm text-slate-600">
        {`${n(s.spasDone)} of ${n(s.spasWithWebsite)} spas with a website shown on their page`}
        {s.spasWaiting ? ` · ${n(s.spasWaiting)} to go` : ''}
        {s.spasNoInfo ? ` · ${n(s.spasNoInfo)} with nothing useful` : ''}
        {s.spasMismatch ? ` · ${n(s.spasMismatch)} linked to another business` : ''}
        {s.spasFailed ? ` · ${n(s.spasFailed)} failed` : ''}
      </p>
      <p className="text-sm text-slate-600">
        {`Claude: ${n(s.inputTokens)} tokens read, ${n(s.outputTokens)} written · about $${s.estimatedUsd.toFixed(2)} so far`}
        {perSpa ? ` ($${perSpa.toFixed(3)} a spa)` : ''}
      </p>
      {s.spasFailed > 0 && (
        <Button variant="secondary" size="sm" disabled={act.isPending} onClick={() => act.mutate('retry-failed')}>Try failed websites again</Button>
      )}
      {act.isError && <p role="alert" className="text-sm text-red-700">{errorMessage(act.error)}</p>}
    </section>
  );
}
