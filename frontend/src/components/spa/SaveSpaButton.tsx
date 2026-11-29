import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import client, { errorMessage } from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import Button from '../common/Button';

export const savedIdsKey = ['saved-spa-ids'];

/** The ids of the spas the signed-in guest saved; empty for visitors. */
export function useSavedSpaIds() {
  const { user } = useAuth();
  return useQuery({
    queryKey: savedIdsKey,
    enabled: !!user,
    queryFn: async () => (await client.get<number[]>('/api/me/favourites/ids')).data.map(String)
  });
}

/** Save or unsave a spa. Visitors are sent to sign in and brought back. */
export default function SaveSpaButton({ spaId }: { spaId: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const ids = useSavedSpaIds();
  const saved = !!ids.data?.includes(spaId);
  const toggle = useMutation({
    mutationFn: async () =>
      saved ? client.delete(`/api/me/favourites/${spaId}`) : client.put(`/api/me/favourites/${spaId}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: savedIdsKey });
      await qc.invalidateQueries({ queryKey: ['saved-spas'] });
    }
  });
  return (
    <>
      <Button
        variant="secondary"
        aria-pressed={saved}
        disabled={toggle.isPending}
        onClick={() =>
          user
            ? toggle.mutate()
            : navigate(`/auth/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`)
        }
      >
        <span aria-hidden="true" className={saved ? 'text-rose-600' : ''}>{saved ? '♥' : '♡'}</span>{' '}
        {saved ? 'Saved' : 'Save spa'}
      </Button>
      {toggle.isError && <span role="alert" className="text-sm text-rose-700">{errorMessage(toggle.error)}</span>}
    </>
  );
}
