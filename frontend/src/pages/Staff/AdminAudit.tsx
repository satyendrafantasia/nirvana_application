import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin } from '../../auth/roles';

type Entry = {
  id: number;
  at: string;
  action: string;
  entity: string;
  entityId?: number;
  actorId?: number;
  actor?: string;
  reason?: string;
  beforeState?: string;
  afterState?: string;
};
type Page = { items: Entry[]; total: number; page: number; pages: number; entities: string[] };

const pretty = (s?: string) => {
  if (!s) return '';
  try { return JSON.stringify(JSON.parse(s)); } catch { return s; }
};

/** Admin › Audit log: who changed what, newest first. */
export default function AdminAudit() {
  const { user } = useAuth();
  const allowed = isAdmin(user?.roles);
  const [entity, setEntity] = useState('');
  const [entityId, setEntityId] = useState('');
  const [actor, setActor] = useState('');
  const [applied, setApplied] = useState({ entity: '', entityId: '', actor: '' });
  const [page, setPage] = useState(0);
  const log = useQuery({
    queryKey: ['admin-audit', applied, page],
    enabled: allowed,
    queryFn: async () => (await client.get<Page>('/api/admin/audit-log', {
      params: { entity: applied.entity || undefined, entityId: applied.entityId || undefined, actor: applied.actor || undefined, page }
    })).data
  });
  if (!allowed) return <div className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Admin access required</h1></div>;
  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Audit log</h1>
        <p className="text-slate-600">Every change the platform team and spas made through the admin and desk tools. Contact details are never stored here.</p>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setPage(0); setApplied({ entity, entityId: entityId.trim(), actor: actor.trim() }); }}>
        <label className="text-sm">What
          <select className="block rounded-xl border px-3 py-2" value={entity} onChange={(e) => setEntity(e.target.value)}>
            <option value="">Everything</option>
            {log.data?.entities.map((e) => <option key={e} value={e}>{e.toLowerCase().replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label className="text-sm">ID<input className="block w-28 rounded-xl border px-3 py-2" inputMode="numeric" value={entityId} onChange={(e) => setEntityId(e.target.value.replace(/\D/g, ''))} /></label>
        <label className="min-w-0 flex-1 text-sm">Who<input className="block w-full rounded-xl border px-3 py-2" placeholder="Name, email or account ID" value={actor} onChange={(e) => setActor(e.target.value)} /></label>
        <Button type="submit">Filter</Button>
      </form>
      {log.isPending && <p role="status">Loading…</p>}
      {log.isError && <p role="alert" className="text-rose-700">{errorMessage(log.error)}</p>}
      {log.data && <p className="text-sm text-slate-600">{log.data.total} entr{log.data.total === 1 ? 'y' : 'ies'}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="text-left text-slate-600"><th className="py-2">When</th><th>Who</th><th>What</th><th>Change</th><th>Reason</th></tr></thead>
          <tbody>
            {log.data?.items.map((e) => (
              <tr key={e.id} className="border-t align-top">
                <td className="py-2 pr-2 whitespace-nowrap">{new Date(e.at).toLocaleString()}</td>
                <td className="pr-2">{e.actor || (e.actorId ? `Account ${e.actorId}` : 'System')}</td>
                <td className="pr-2">{e.action.toLowerCase().replaceAll('_', ' ')} · {e.entity.toLowerCase().replaceAll('_', ' ')} {e.entityId || ''}</td>
                <td className="pr-2 break-all font-mono text-xs">{[pretty(e.beforeState), pretty(e.afterState)].filter(Boolean).join(' → ')}</td>
                <td className="break-words">{e.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {log.data && log.data.pages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Newer</Button>
          <span className="text-sm">Page {page + 1} of {log.data.pages}</span>
          <Button variant="secondary" disabled={page + 1 >= log.data.pages} onClick={() => setPage((p) => p + 1)}>Older</Button>
        </div>
      )}
    </div>
  );
}
