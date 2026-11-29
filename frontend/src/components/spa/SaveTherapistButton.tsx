import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client from '../../api/client';
import { useAuth } from '../../hooks/useAuth';

export const savedTherapistIdsKey = ['saved-therapist-ids'];

/** A small heart next to a therapist's name; shown to signed-in guests only. */
export default function SaveTherapistButton({ therapistId, name }: { therapistId: string; name: string }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const ids = useQuery({
    queryKey: savedTherapistIdsKey,
    enabled: !!user,
    queryFn: async () => (await client.get<number[]>('/api/me/favourites/therapists/ids')).data.map(String)
  });
  const saved = !!ids.data?.includes(therapistId);
  const toggle = useMutation({
    mutationFn: () => saved ? client.delete(`/api/me/favourites/therapists/${therapistId}`) : client.put(`/api/me/favourites/therapists/${therapistId}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: savedTherapistIdsKey });
      await qc.invalidateQueries({ queryKey: ['saved-therapists'] });
    }
  });
  if (!user) return null;
  return (
    <button type="button" aria-pressed={saved} aria-label={saved ? `Remove ${name} from saved therapists` : `Save ${name}`}
      disabled={toggle.isPending} onClick={(e) => { e.stopPropagation(); toggle.mutate(); }}
      className={`px-1 text-lg leading-none ${saved ? 'text-rose-600' : 'text-slate-400 hover:text-rose-600'}`}>
      {saved ? '♥' : '♡'}
    </button>
  );
}
