import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';

export type DeploymentStatus = {
  liveCommit: string;
  deployedAt: string;
  lastDeployment: { outcome: 'SUCCEEDED' | 'ROLLED_BACK' | 'FAILED'; at: string; commit: string; ciAttempt?: string } | null;
  pendingCommit?: string;
  observedAt: string;
};

const repo = 'https://github.com/satyendrafantasia/nirvana_application';
const outcomes = {
  SUCCEEDED: ['Succeeded', 'bg-emerald-50 text-emerald-800'],
  ROLLED_BACK: ['Rolled back', 'bg-amber-50 text-amber-900'],
  FAILED: ['Failed before cutover', 'bg-rose-50 text-rose-800']
} as const;
const dates = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Kolkata'
});

function Time({ value }: { value: string }) {
  return <time dateTime={value}>{dates.format(new Date(value))} IST</time>;
}

export function DeploymentDetails({ data }: { data: DeploymentStatus }) {
  const last = data.lastDeployment;
  const run = last?.ciAttempt?.match(/^(\d+)\/(\d+)$/);
  return <>
    {data.pendingCommit && <p role="status">Rollout in progress for <code>{data.pendingCommit.slice(0, 7)}</code>.</p>}
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Verified live commit</h2>
        <a className="block font-mono text-3xl font-semibold text-primary-800 underline" href={repo + '/commit/' + data.liveCommit}>
          {data.liveCommit.slice(0, 7)}
        </a>
        <p className="text-sm">Active since <Time value={data.deployedAt} /></p>
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Last deployment</h2>
        {last ? <>
          <span className={'inline-block rounded-full px-3 py-1 font-medium ' + outcomes[last.outcome][1]}>{outcomes[last.outcome][0]}</span>
          <p className="text-sm"><Time value={last.at} /></p>
          {last.outcome === 'ROLLED_BACK' && <p>The previous release was restored and verified.</p>}
          {last.outcome === 'FAILED' && <p>Staging failed for <code>{last.commit.slice(0, 7)}</code>.</p>}
          {run && <a className="text-sm underline" href={repo + '/actions/runs/' + run[1] + '/attempts/' + run[2]}>View CI run</a>}
        </> : <p>No verified outcome is available for this release.</p>}
      </section>
    </div>
    <p className="text-sm text-slate-600">Last observed <Time value={data.observedAt} /></p>
    {Date.now() - Date.parse(data.observedAt) > 120_000 &&
      <p role="status" className="text-amber-800">The status feed is delayed. These are the last observed values.</p>}
  </>;
}

export default function AdminDeploymentStatus() {
  const query = useQuery({
    queryKey: ['admin-deployment-status'],
    queryFn: async () => (await client.get<DeploymentStatus>('/api/admin/deployment-status')).data,
    refetchInterval: 20_000,
    retry: false
  });
  return <main className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-3xl font-bold">Deployment status</h1><p>nirvana-spa.in · AWS production</p></div>
      <button type="button" className="rounded-xl border px-4 py-2" disabled={query.isFetching}
        onClick={() => void query.refetch()}>{query.isFetching ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    {query.isPending && <p role="status">Loading deployment status…</p>}
    {query.isError && <p role="alert">Deployment status is unavailable. Try refreshing.</p>}
    {query.data && <DeploymentDetails data={query.data} />}
  </main>;
}
