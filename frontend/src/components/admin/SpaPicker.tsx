import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isOps } from '../../auth/roles';

export type PickedSpa = {
  id: number;
  name: string;
  city?: string;
  active?: boolean;
  verified?: boolean;
  kycStatus?: string;
  kycRequestedAt?: string;
  kycRejectedReason?: string;
  suspended?: boolean;
  rating?: number;
  ratingCount?: number;
  fromLead?: boolean;
};

/** The platform team searches every spa; an owner picks one of their own. */
export function useSpaList(q: string, kyc?: string) {
  const { user } = useAuth();
  const team = isOps(user?.roles);
  return useQuery({
    queryKey: ['spa-list', team, q, kyc],
    queryFn: async () =>
      team
        ? (await client.get<PickedSpa[]>('/api/admin/spa-status', { params: { q: q || undefined, kyc } })).data
        : (await client.get<PickedSpa[]>('/api/onboarding/spas')).data
  });
}

/** Choose the spa a screen works on. */
export default function SpaPicker({ value, onChange }: { value?: PickedSpa; onChange: (s: PickedSpa) => void }) {
  const { user } = useAuth();
  const team = isOps(user?.roles);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const list = useSpaList(q);
  const spas = list.data ?? [];
  // An owner with one spa doesn't need to choose.
  const only = !team && spas.length === 1 && !value ? spas[0] : undefined;
  useEffect(() => { if (only) onChange(only); }, [only, onChange]);
  return (
    <div className="space-y-2">
      {team && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
          <input className="min-w-0 flex-1 rounded-xl border px-3 py-2" aria-label="Find a spa" placeholder="Spa name, city or ID"
            value={typed} onChange={(e) => setTyped(e.target.value)} />
          <Button type="submit">Find</Button>
        </form>
      )}
      {list.isError && <p role="alert" className="text-rose-700">{errorMessage(list.error)}</p>}
      <label className="block text-sm">Spa
        <select className="block w-full rounded-xl border px-3 py-2" value={value?.id ?? ''}
          onChange={(e) => { const s = spas.find((x) => String(x.id) === e.target.value); if (s) onChange(s); }}>
          <option value="" disabled>{list.isPending ? 'Loading spas…' : spas.length ? 'Choose a spa' : 'No spas found'}</option>
          {spas.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? `, ${s.city}` : ''} (#{s.id})</option>)}
        </select>
      </label>
    </div>
  );
}
