import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin } from '../../auth/roles';

export type Integration = {
  key: string;
  name: string;
  purpose: string;
  state: 'OK' | 'WARNING' | 'OFF';
  detail: string;
  sent24h: number;
  failed24h: number;
  lastSuccess?: string;
};

const BADGE: Record<Integration['state'], [string, string, string]> = {
  OK: ['✓', 'Working', 'bg-emerald-50 text-emerald-800'],
  WARNING: ['!', 'Needs attention', 'bg-amber-50 text-amber-800'],
  OFF: ['–', 'Not set up', 'bg-slate-100 text-slate-700']
};

export function IntegrationCard({ i }: { i: Integration }) {
  const [icon, label, tone] = BADGE[i.state];
  return (
    <article className="card space-y-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{i.name}</h2>
          <p className="text-sm text-slate-600">{i.purpose}</p>
        </div>
        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-sm ${tone}`}><span aria-hidden="true">{icon} </span>{label}</span>
      </div>
      <p className="text-sm">{i.detail}</p>
      {(i.sent24h > 0 || i.failed24h > 0) && (
        <p className="text-sm text-slate-600">Last 24 hours: {i.sent24h} sent{i.failed24h > 0 && <span className="text-rose-700"> · {i.failed24h} failed</span>}</p>
      )}
      {i.lastSuccess && <p className="text-xs text-slate-500">Last success {new Date(i.lastSuccess).toLocaleString()}</p>}
    </article>
  );
}

/** Admin › Integrations: whether each outside service is set up and delivering. */
export default function AdminIntegrations() {
  const { user } = useAuth();
  const allowed = isAdmin(user?.roles);
  const list = useQuery({
    queryKey: ['admin-integrations'],
    enabled: allowed,
    refetchInterval: 60_000,
    queryFn: async () => (await client.get<Integration[]>('/api/admin/integrations')).data
  });
  if (!allowed) return <div className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Admin access required</h1></div>;
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="text-3xl font-bold">Integrations</h1>
        <p className="text-slate-600">Whether payments, email, texts and the other services are set up on this server, and how deliveries went in the last day.</p>
      </div>
      {list.isPending && <p role="status">Checking…</p>}
      {list.isError && <p role="alert" className="text-rose-700">{errorMessage(list.error)}</p>}
      <div className="grid gap-3 md:grid-cols-2">{list.data?.map((i) => <IntegrationCard key={i.key} i={i} />)}</div>
    </div>
  );
}
