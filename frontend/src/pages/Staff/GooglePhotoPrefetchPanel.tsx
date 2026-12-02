import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

export type PhotoServing = {
  days: number; storedLists: number; googleLists: number; storedImages: number; googleImages: number; storedShare: number;
};

export type PhotoPrefetchStatus = {
  configured: boolean; running: boolean; stoppedReason?: string | null; cities: string[];
  workers: number; busyWorkers: number; credits?: number | null; creditFloor: number; creditsPerSpa: number;
  spasInScope: number; spasDone: number; spasWaiting: number; spasFailed: number; spasNotFound: number;
  photosStored: number; serving: PhotoServing;
};

const n = (v: number) => new Intl.NumberFormat('en-IN').format(v);

/**
 * Admin › Google data › Spa photos: collects spa photo URLs through scrape.do for the configured
 * cities, and shows how many carousel requests were answered from them instead of Google Places.
 */
export default function GooglePhotoPrefetchPanel({ enabled = true }: { enabled?: boolean }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['google-data', 'photos'],
    enabled,
    queryFn: async () => (await client.get<PhotoPrefetchStatus>('/api/admin/google-data/photos')).data,
    refetchInterval: (q) => (q.state.data?.running ? 5_000 : false)
  });
  const act = useMutation({
    mutationFn: async (what: 'start' | 'pause' | 'retry-failed') => (await client.post('/api/admin/google-data/photos/' + what)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['google-data', 'photos'] })
  });

  const s = status.data;
  if (status.isError) return <p role="alert">{errorMessage(status.error)}</p>;
  if (!s) return null;
  const finished = s.spasDone + s.spasFailed + s.spasNotFound;
  const value = s.spasInScope ? Math.min(100, Math.round((finished / s.spasInScope) * 100)) : 0;
  const v = s.serving;
  const fromGoogle = v.googleLists + v.googleImages;
  const fromStored = v.storedLists + v.storedImages;
  return (
    <section className="card space-y-3 p-5" aria-labelledby="photo-prefetch-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="photo-prefetch-heading" className="text-lg font-semibold">Spa photos</h2>
          <p className="text-sm text-slate-600">
            Loads more Google Maps photos of the spas already on Nirvana, city by city: {s.cities.join(', ') || 'no cities'}. The photo
            carousel then shows them from Nirvana; a spa with none stored still loads its photos from Google Places. {s.creditsPerSpa} credits a spa;
            spas already done are not paid for again.
          </p>
        </div>
        {s.running
          ? <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('pause')}>Pause photos</Button>
          : <Button variant="secondary" disabled={act.isPending || !s.configured} onClick={() => act.mutate('start')}>Load more photos</Button>}
      </div>
      <p className="text-sm font-medium">
        {s.running ? `Collecting… (${s.busyWorkers} of ${s.workers} requests running)` : 'Stopped'}
        {!s.running && s.stoppedReason ? ` · ${s.stoppedReason}` : ''}
      </p>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Spa photos collected"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <div className="h-full rounded-full bg-primary-600" style={{ width: `${value}%` }} />
      </div>
      <p className="text-sm text-slate-600">
        {`${n(s.spasDone)} of ${n(s.spasInScope)} spas done · ${n(s.photosStored)} photos stored`}
        {s.spasWaiting ? ` · ${n(s.spasWaiting)} to go` : ''}
        {s.spasNotFound ? ` · ${n(s.spasNotFound)} not on Google any more` : ''}
        {s.spasFailed ? ` · ${n(s.spasFailed)} failed` : ''}
      </p>
      <p className="text-sm text-slate-600" data-testid="photo-serving">
        Last {v.days} days: {n(fromStored)} photo requests served from Nirvana, {n(fromGoogle)} from Google Places
        {fromStored + fromGoogle ? ` (${Math.round(v.storedShare * 100)}% saved)` : ''}
        {` · lists ${n(v.storedLists)} / ${n(v.googleLists)}, images ${n(v.storedImages)} / ${n(v.googleImages)}`}
      </p>
      {s.spasFailed > 0 && (
        <Button variant="secondary" size="sm" disabled={act.isPending} onClick={() => act.mutate('retry-failed')}>Try failed photos again</Button>
      )}
      {act.isError && <p role="alert" className="text-sm text-red-700">{errorMessage(act.error)}</p>}
    </section>
  );
}
