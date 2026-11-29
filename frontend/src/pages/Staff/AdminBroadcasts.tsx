import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin } from '../../auth/roles';

/** Admin › Broadcasts: one email to every live spa, or to the spas in one city. */
export default function AdminBroadcasts() {
  const { user } = useAuth();
  const allowed = isAdmin(user?.roles);
  const [city, setCity] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);
  const audience = useQuery({
    queryKey: ['broadcast-recipients', city.trim()],
    enabled: allowed,
    queryFn: async () => (await client.get<{ count: number; max: number }>('/api/admin/broadcasts/recipients',
      { params: { city: city.trim() || undefined } })).data
  });
  const send = useMutation({
    mutationFn: async () => (await client.post<{ queued: number; audience: string }>('/api/admin/broadcasts',
      { subject: subject.trim(), message: message.trim(), city: city.trim() || undefined })).data,
    onSuccess: () => { setConfirm(false); setSubject(''); setMessage(''); }
  });
  if (!allowed) return <div className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Admin access required</h1></div>;
  const count = audience.data?.count ?? 0;
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Broadcast to spas</h1>
        <p className="text-slate-600">An email from the Nirvana team to spa owners: a policy change, a holiday notice, a new feature. Write plain text; a blank line starts a new paragraph.</p>
      </div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setConfirm(true); }}>
        <label className="block space-y-1"><span>City (leave empty for every city)</span>
          <input className="w-full rounded-xl border px-3 py-2" value={city} onChange={(e) => { setCity(e.target.value); setConfirm(false); }} placeholder="Jaipur" />
        </label>
        <p className="text-sm text-slate-600" role="status">
          {audience.isFetching ? 'Counting spas…' : `${count} live spa${count === 1 ? '' : 's'} with an email address will get it.`}
          {count > (audience.data?.max ?? Infinity) && ` That's more than ${audience.data?.max}; pick a city.`}
        </p>
        <label className="block space-y-1"><span>Subject</span>
          <input className="w-full rounded-xl border px-3 py-2" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className="block space-y-1"><span>Message</span>
          <textarea className="w-full rounded-xl border px-3 py-2" rows={8} maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        {!confirm ? (
          <Button type="submit" disabled={!subject.trim() || !message.trim() || count === 0}>Review and send</Button>
        ) : (
          <div className="space-y-2 rounded-xl border bg-amber-50 p-3">
            <p>Send “{subject.trim()}” to {count} spa{count === 1 ? '' : 's'}{city.trim() ? ` in ${city.trim()}` : ''}? Emails can't be recalled.</p>
            <div className="flex gap-2">
              <Button type="button" disabled={send.isPending} onClick={() => send.mutate()}>Yes, send it</Button>
              <Button type="button" variant="secondary" onClick={() => setConfirm(false)}>Back</Button>
            </div>
          </div>
        )}
      </form>
      {send.isError && <p role="alert" className="text-rose-700">{errorMessage(send.error)}</p>}
      {send.data && <p role="status" className="text-emerald-700">Sending to {send.data.queued} spas ({send.data.audience}). The audit log records how many went out.</p>}
    </div>
  );
}
