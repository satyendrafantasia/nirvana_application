import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { ago, unreadKey, type NotificationPage } from '../../components/layout/NotificationBell';

const CHANNEL: Record<string, string> = { EMAIL: 'Email', SMS: 'Text', WHATSAPP: 'WhatsApp', PUSH: 'App' };

/** Every booking update and message sent to the guest, newest first. */
export default function Notifications() {
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  const list = useQuery({
    queryKey: ['notifications', page, 20],
    queryFn: async () => (await client.get<NotificationPage>('/api/notifications/me', { params: { page, size: 20 } })).data
  });
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: unreadKey });
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  const read = useMutation({ mutationFn: (id: number) => client.post(`/api/notifications/${id}/read`), onSuccess: refresh });
  const readAll = useMutation({ mutationFn: () => client.post('/api/notifications/me/read-all'), onSuccess: refresh });
  const items = list.data?.notifications ?? [];
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Notifications</h1>
        {items.some((n) => !n.readAt) && (
          <Button variant="secondary" disabled={readAll.isPending} onClick={() => readAll.mutate()}>Mark all as read</Button>
        )}
      </div>
      <p className="text-slate-600">Booking confirmations, reminders, changes and other updates we've sent you.</p>
      {list.isPending && <p role="status">Loading…</p>}
      {list.isError && <p role="alert" className="text-rose-700">{errorMessage(list.error)}</p>}
      {list.data && items.length === 0 && <p className="card p-6 text-slate-600">No updates yet. When you book, confirmations and reminders show here.</p>}
      <ul className="space-y-2">
        {items.map((n) => (
          <li key={n.id} className={`card flex items-start justify-between gap-3 p-4 ${n.readAt ? '' : 'border-primary-300 bg-primary-50'}`}>
            <div className="min-w-0">
              <p className="font-medium">
                {!n.readAt && <span className="sr-only">Unread: </span>}
                {n.title || 'Update'}
              </p>
              <p className="text-sm text-slate-600">
                {CHANNEL[n.channel] ?? n.channel}{n.status === 'FAILED' ? ' · could not be delivered' : ''} · {ago(n.sentAt || n.createdAt)}
              </p>
            </div>
            {!n.readAt && (
              <button type="button" className="whitespace-nowrap text-sm underline" disabled={read.isPending} onClick={() => read.mutate(n.id)}>
                Mark read
              </button>
            )}
          </li>
        ))}
      </ul>
      {list.data && list.data.totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Newer</Button>
          <span className="text-sm">Page {page + 1} of {list.data.totalPages}</span>
          <Button variant="secondary" disabled={page + 1 >= list.data.totalPages} onClick={() => setPage((p) => p + 1)}>Older</Button>
        </div>
      )}
    </div>
  );
}
