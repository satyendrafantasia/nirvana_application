import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

type Company = { id: number; name: string; domain: string; contactPerson: string; contactEmail: string; status: string };
type Deal = { id: number; dealName: string; description?: string; couponType: string; totalSessionsPerEmployee?: number; globalPackageType?: string; startDate?: string; endDate?: string; status: string };
type Upload = { id: number; corporateDealId: number; originalFileName: string; status: string; totalRecords?: number; successCount?: number; failureCount?: number; createdAt?: string };
type Employee = { id: number; employeeEmail: string; employeeIdentifier?: string; status: string; userId?: number };

const field = 'rounded-xl border px-3 py-2';
const KINDS: [string, string][] = [['SINGLE_SERVICE', 'One treatment'], ['MULTI_SERVICE', 'Several treatments'], ['GLOBAL_PACKAGE_ACCESS', 'Package access']];
function Alert({ error }: { error: unknown }) { return error ? <p role="alert" className="text-rose-700">{errorMessage(error)}</p> : null; }

function AddCompany({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', domain: '', contactPerson: '', contactEmail: '' });
  const save = useMutation({
    mutationFn: () => client.post('/api/v1/corporates', { ...f, domain: f.domain.trim().toLowerCase() }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['corporates'] }); onDone(); }
  });
  return (
    <form className="grid gap-2 rounded-xl border p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {([['name', 'Company name'], ['domain', 'Email domain (acme.com)'], ['contactPerson', 'Contact person'], ['contactEmail', 'Contact email']] as const).map(([k, label]) => (
        <label key={k} className="text-sm">{label}<input className={`${field} block w-full`} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} /></label>
      ))}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={Object.values(f).some((v) => !v.trim()) || save.isPending}>Add company</Button>
        <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
      </div>
      <div className="sm:col-span-2"><Alert error={save.error} /></div>
    </form>
  );
}

function CompanyPanel({ company }: { company: Company }) {
  const qc = useQueryClient();
  const base = `/api/v1/corporates/${company.id}`;
  const deals = useQuery({ queryKey: ['corp-deals', company.id], queryFn: async () => (await client.get<Deal[]>(`${base}/deals`)).data });
  const uploads = useQuery({ queryKey: ['corp-uploads', company.id], queryFn: async () => (await client.get<Upload[]>(`${base}/onboarding/uploads`)).data });
  const employees = useQuery({ queryKey: ['corp-employees', company.id], queryFn: async () => (await client.get<Employee[]>(`${base}/employees`)).data });
  const [d, setD] = useState({ dealName: '', description: '', couponType: 'SINGLE_SERVICE', sessions: '', startDate: '', endDate: '' });
  const [file, setFile] = useState<File>();
  const [dealForUpload, setDealForUpload] = useState('');
  const refresh = () => ['corp-deals', 'corp-uploads', 'corp-employees'].forEach((k) => void qc.invalidateQueries({ queryKey: [k, company.id] }));
  const addDeal = useMutation({
    mutationFn: () => client.post(`${base}/deals`, {
      dealName: d.dealName.trim(), description: d.description.trim() || undefined, couponType: d.couponType,
      totalSessionsPerEmployee: d.sessions ? Number(d.sessions) : undefined, startDate: d.startDate || undefined, endDate: d.endDate || undefined
    }),
    onSuccess: () => { setD({ dealName: '', description: '', couponType: 'SINGLE_SERVICE', sessions: '', startDate: '', endDate: '' }); refresh(); }
  });
  const paid = useMutation({ mutationFn: (dealId: number) => client.post(`${base}/deals/${dealId}/payment/confirm`), onSuccess: refresh });
  const upload = useMutation({
    mutationFn: () => { const form = new FormData(); form.append('file', file!); return client.post(`${base}/deals/${dealForUpload}/employees/upload`, form); },
    onSuccess: () => { setFile(undefined); refresh(); }
  });
  return (
    <section className="card space-y-5 p-5" aria-labelledby={`co-${company.id}`}>
      <header>
        <h2 id={`co-${company.id}`} className="text-xl font-semibold">{company.name}</h2>
        <p className="text-sm text-slate-600">@{company.domain} · {company.contactPerson} · {company.contactEmail} · {company.status.toLowerCase()}</p>
      </header>
      <div className="space-y-2">
        <h3 className="font-semibold">Deals</h3>
        <Alert error={deals.error ?? paid.error} />
        {deals.data?.length === 0 && <p className="text-sm text-slate-600">No deals yet.</p>}
        <ul className="space-y-1 text-sm">
          {deals.data?.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2">
              <span><span className="font-medium">{x.dealName}</span> · {KINDS.find(([k]) => k === x.couponType)?.[1] ?? x.couponType}
                {x.totalSessionsPerEmployee ? ` · ${x.totalSessionsPerEmployee} sessions each` : ''}{x.startDate ? ` · ${x.startDate} to ${x.endDate ?? 'open'}` : ''} · {x.status.toLowerCase()}</span>
              <Button variant="secondary" disabled={paid.isPending} onClick={() => window.confirm(`Record that ${company.name} paid the invoice for “${x.dealName}”?`) && paid.mutate(x.id)}>Invoice paid</Button>
            </li>
          ))}
        </ul>
        <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); addDeal.mutate(); }}>
          <input className={field} aria-label="Deal name" placeholder="Deal name" value={d.dealName} onChange={(e) => setD({ ...d, dealName: e.target.value })} />
          <select className={field} aria-label="Kind" value={d.couponType} onChange={(e) => setD({ ...d, couponType: e.target.value })}>
            {KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
          <input className={field} aria-label="Sessions per employee" placeholder="Sessions per employee" inputMode="numeric" value={d.sessions} onChange={(e) => setD({ ...d, sessions: e.target.value.replace(/\D/g, '') })} />
          <label className="text-sm">Starts<input type="date" className={`${field} block w-full`} value={d.startDate} onChange={(e) => setD({ ...d, startDate: e.target.value })} /></label>
          <label className="text-sm">Ends<input type="date" className={`${field} block w-full`} value={d.endDate} onChange={(e) => setD({ ...d, endDate: e.target.value })} /></label>
          <input className={field} aria-label="Description" placeholder="Description" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
          <div className="sm:col-span-3"><Button type="submit" disabled={!d.dealName.trim() || addDeal.isPending}>Add deal</Button></div>
        </form>
        <Alert error={addDeal.error} />
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Employees</h3>
        <p className="text-sm text-slate-600">Upload a CSV of employee work emails for a deal; they get the benefit when they sign up with that email.</p>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); upload.mutate(); }}>
          <select className={field} aria-label="Deal" value={dealForUpload} onChange={(e) => setDealForUpload(e.target.value)}>
            <option value="">Choose a deal…</option>{deals.data?.map((x) => <option key={x.id} value={x.id}>{x.dealName}</option>)}
          </select>
          <input type="file" accept=".csv,text/csv" aria-label="Employee CSV" onChange={(e) => setFile(e.target.files?.[0])} />
          <Button type="submit" disabled={!file || !dealForUpload || upload.isPending}>Upload</Button>
        </form>
        <Alert error={upload.error ?? uploads.error ?? employees.error} />
        {uploads.data && uploads.data.length > 0 && (
          <ul className="text-sm">{uploads.data.map((u) => <li key={u.id}>{u.originalFileName} · {u.status.toLowerCase()} · {u.successCount ?? 0} added, {u.failureCount ?? 0} failed</li>)}</ul>
        )}
        <p className="text-sm">{employees.data?.length ?? 0} employee{employees.data?.length === 1 ? '' : 's'} enrolled{employees.data?.length ? `, ${employees.data.filter((e) => e.userId).length} signed up` : ''}.</p>
      </div>
    </section>
  );
}

/** Admin › Corporate partners: companies, their deals and employees. */
export default function Corporates() {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<number>();
  const list = useQuery({ queryKey: ['corporates'], queryFn: async () => (await client.get<Company[]>('/api/v1/corporates')).data });
  const company = list.data?.find((c) => c.id === open);
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-3xl font-bold">Corporate partners</h1><p className="text-slate-600">Companies that give their employees spa benefits.</p></div>
        {!adding && <Button onClick={() => setAdding(true)}>Add company</Button>}
      </div>
      {adding && <AddCompany onDone={() => setAdding(false)} />}
      {list.isPending && <p role="status">Loading…</p>}
      <Alert error={list.error} />
      {list.data?.length === 0 && <p className="card p-6 text-slate-600">No companies yet.</p>}
      <div className="flex flex-wrap gap-2">
        {list.data?.map((c) => (
          <button key={c.id} type="button" aria-pressed={open === c.id} onClick={() => setOpen(c.id)}
            className={`rounded-xl border px-4 py-2 ${open === c.id ? 'bg-primary-700 text-white' : 'bg-white'}`}>{c.name}</button>
        ))}
      </div>
      {company && <CompanyPanel key={company.id} company={company} />}
    </div>
  );
}
