import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import SpaPhotoCarousel from '../../components/spa/SpaPhotoCarousel';
import { savedIdsKey } from '../../components/spa/SaveSpaButton';
import { savedTherapistIdsKey } from '../../components/spa/SaveTherapistButton';

export type SavedSpa = { spaId: number; name: string; city?: string; rating?: number; ratingCount?: number; photo?: string };

/** My saved spas: the ones the guest hearted, newest first, each one tap from booking. */
export default function SavedSpas() {
  const qc = useQueryClient();
  const saved = useQuery({
    queryKey: ['saved-spas'],
    queryFn: async () => (await client.get<SavedSpa[]>('/api/me/favourites')).data
  });
  const remove = useMutation({
    mutationFn: (spaId: number) => client.delete(`/api/me/favourites/${spaId}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['saved-spas'] });
      await qc.invalidateQueries({ queryKey: savedIdsKey });
    }
  });
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <h1 className="text-3xl font-bold">Saved spas</h1>
      {saved.isPending && <p role="status">Loading your saved spas…</p>}
      {saved.isError && <p role="alert" className="text-rose-700">{errorMessage(saved.error)}</p>}
      {saved.data?.length === 0 && (
        <p className="card p-6 text-slate-600">
          Nothing saved yet. Tap <span aria-hidden="true">♡</span> Save spa on any spa to keep it here.{' '}
          <Link className="underline" to="/spas">Explore spas</Link>
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {saved.data?.map((s) => (
          <li key={s.spaId} className="card overflow-hidden">
            {s.photo && (
              <SpaPhotoCarousel spaId={String(s.spaId)} name={s.name} cover={s.photo} href={`/spas/${s.spaId}`} className="h-40" />
            )}
            <div className="space-y-2 p-4">
              <Link to={`/spas/${s.spaId}`} className="block text-lg font-semibold hover:underline">{s.name}</Link>
              <p className="text-sm text-slate-600">
                {[s.city, s.rating && s.ratingCount ? `★ ${s.rating.toFixed(1)} (${s.ratingCount})` : null].filter(Boolean).join(' · ')}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button as="a" href={`/spas/${s.spaId}#services`}>Book</Button>
                <Button variant="secondary" disabled={remove.isPending} onClick={() => remove.mutate(s.spaId)}>Remove</Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {remove.isError && <p role="alert" className="text-rose-700">{errorMessage(remove.error)}</p>}
      <SavedTherapists />
    </div>
  );
}

export type SavedTherapist = { therapistId: number; name: string; spaId: number; spaName: string; photo?: string };

/** Therapists the guest hearted while booking, so they can ask for them again. */
export function SavedTherapists() {
  const qc = useQueryClient();
  const saved = useQuery({
    queryKey: ['saved-therapists'],
    queryFn: async () => (await client.get<SavedTherapist[]>('/api/me/favourites/therapists')).data
  });
  const remove = useMutation({
    mutationFn: (id: number) => client.delete(`/api/me/favourites/therapists/${id}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['saved-therapists'] });
      await qc.invalidateQueries({ queryKey: savedTherapistIdsKey });
    }
  });
  if (!saved.data?.length) return null;
  return (
    <section className="space-y-3" aria-labelledby="saved-therapists">
      <h2 id="saved-therapists" className="text-2xl font-semibold">Saved therapists</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {saved.data.map((t) => (
          <li key={t.therapistId} className="card flex items-center gap-3 p-3">
            {t.photo && <img src={t.photo} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{t.name}</p>
              <Link className="text-sm underline" to={`/spas/${t.spaId}`}>{t.spaName}</Link>
            </div>
            <Button variant="secondary" disabled={remove.isPending} onClick={() => remove.mutate(t.therapistId)}>Remove</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
