import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client from '../../api/client';
import { useAuth } from '../../hooks/useAuth';

export type GuestNotification = {
  id: number;
  channel: string;
  status: string;
  templateCode?: string;
  title?: string;
  message?: string;
  sentAt?: string;
  readAt?: string;
  createdAt?: string;
};
export type NotificationPage = { notifications: GuestNotification[]; totalElements: number; totalPages: number; page: number };

export const unreadKey = ['notifications-unread'];

/** "2h ago", "3 Dec". */
export const ago = (iso?: string, now = Date.now()) => {
  if (!iso) return '';
  const mins = Math.round((now - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/** A bell in the top bar: how many updates are unread, and the latest few. */
export default function NotificationBell() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const unread = useQuery({
    queryKey: unreadKey,
    enabled: !!user,
    refetchInterval: 2 * 60 * 1000,
    queryFn: async () => (await client.get<{ unread: number }>('/api/notifications/me/unread-count')).data.unread
  });
  const latest = useQuery({
    queryKey: ['notifications', 0, 6],
    enabled: !!user && open,
    queryFn: async () => (await client.get<NotificationPage>('/api/notifications/me', { params: { page: 0, size: 6 } })).data
  });
  const readAll = useMutation({
    mutationFn: () => client.post('/api/notifications/me/read-all'),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: unreadKey });
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    }
  });
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!user) return null;
  const count = unread.data ?? 0;
  return (
    <div className="relative" ref={box}>
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}
        aria-label={count ? `Notifications, ${count} unread` : 'Notifications'} className="relative px-2 py-1 text-xl leading-none">
        <span aria-hidden="true">🔔</span>
        {count > 0 && (
          <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-[1.1rem] rounded-full bg-rose-600 px-1 text-center text-[0.65rem] font-semibold leading-[1.1rem] text-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-white p-2 shadow-xl">
          <div className="flex items-center justify-between px-2 py-1">
            <p className="font-semibold">Updates</p>
            {count > 0 && (
              <button type="button" className="text-sm underline" disabled={readAll.isPending} onClick={() => readAll.mutate()}>Mark all read</button>
            )}
          </div>
          {latest.isPending && <p role="status" className="px-2 py-3 text-sm">Loading…</p>}
          {latest.data?.notifications.length === 0 && <p className="px-2 py-3 text-sm text-slate-600">Nothing yet. Booking updates will show here.</p>}
          <ul>
            {latest.data?.notifications.map((n) => (
              <li key={n.id} className={`rounded-lg px-2 py-2 ${n.readAt ? '' : 'bg-primary-50'}`}>
                <p className="text-sm font-medium">{n.title || 'Update'}</p>
                <p className="text-xs text-slate-600">{ago(n.sentAt || n.createdAt)}</p>
              </li>
            ))}
          </ul>
          <Link to="/features/notifications" onClick={() => setOpen(false)} className="block rounded-lg px-2 py-2 text-center text-sm underline">
            See all updates
          </Link>
        </div>
      )}
    </div>
  );
}
