import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

export type InviteResult = { leadId: number; spaId?: number; outcome: string };

export const inviteOutcome = (outcome: string) =>
  ({
    SENT: 'Invite sent',
    RECENTLY_INVITED: 'Invited in the last 3 days',
    NO_MOBILE: 'No mobile number on the listing',
    NOT_CLAIMABLE: 'Already has an owner or a claim under review',
    NOT_ONBOARDED: 'Not live on Nirvana yet',
    FAILED: 'Could not send. Try again later'
  })[outcome] || outcome;

/** Whether claim invites can be sent (a DLT template id is configured). */
export function useClaimInvitesEnabled(enabled = true) {
  return useQuery({
    queryKey: ['claim-invites-config'],
    enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => (await client.get<{ enabled: boolean }>('/api/admin/claim-invites/config')).data.enabled
  });
}

export function useSendInvites() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (leadIds: number[]) => (await client.post<InviteResult[]>('/api/admin/claim-invites', { leadIds })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['spa-leads'] })
  });
}

/** Sends the owner of one imported spa a private link to take it over. */
export function InviteOwner({ leadId, name, lastInviteAt }: { leadId: number; name: string; lastInviteAt?: string }) {
  const send = useSendInvites();
  const result = send.data?.[0];
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button
        variant="secondary"
        disabled={send.isPending}
        onClick={() => {
          if (window.confirm(`Text ${name} a link to manage its spa on Nirvana? It goes to the mobile number on the listing.`))
            send.mutate([leadId]);
        }}
      >
        {send.isPending ? 'Sending…' : 'Invite owner by SMS'}
      </Button>
      {lastInviteAt && !result && (
        <span className="text-slate-600">Last invited {new Date(lastInviteAt).toLocaleDateString()}</span>
      )}
      {result && <span role="status">{inviteOutcome(result.outcome)}</span>}
      {send.isError && <span role="alert" className="text-rose-700">{errorMessage(send.error)}</span>}
    </div>
  );
}

/** Invites the owners of every selected spa at once, then lists what happened to each. */
export function BulkInvite({ leadIds, names, onDone }: { leadIds: number[]; names: Record<number, string>; onDone: () => void }) {
  const send = useSendInvites();
  const [sentNames, setSentNames] = useState<Record<number, string>>({});
  return (
    <section className="card space-y-3 p-4" aria-labelledby="bulk-invite">
      <h2 id="bulk-invite" className="font-semibold">Invite owners to take over their spas</h2>
      <p className="text-sm text-slate-600">
        Each spa gets one SMS at the mobile number on its listing, with a private link that works once for 14 days. Spas invited in
        the last 3 days are skipped.
      </p>
      <Button
        disabled={!leadIds.length || leadIds.length > 50 || send.isPending}
        onClick={() => {
          setSentNames(names);
          send.mutate(leadIds, { onSuccess: onDone });
        }}
      >
        {send.isPending ? 'Sending…' : `Send ${leadIds.length} invites`}
      </Button>
      {leadIds.length > 50 && <p className="text-sm text-rose-700">Choose at most 50 spas at a time.</p>}
      {send.isError && <p role="alert" className="text-rose-700">{errorMessage(send.error)}</p>}
      {send.data && (
        <ul role="status" className="list-disc pl-5 text-sm">
          {send.data.map((r) => (
            <li key={r.leadId}>
              {sentNames[r.leadId] || `Lead ${r.leadId}`}: {inviteOutcome(r.outcome)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
