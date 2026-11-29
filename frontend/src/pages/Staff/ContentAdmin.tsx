import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

type Faq = { id: number; question: string; answer: string; category?: string; isActive?: boolean };
type Template = { id: number; code: string; channel: string; name?: string; subject?: string; body: string; locale?: string; description?: string; enabled?: boolean };
type Variant = { id: number; experimentKey: string; variantKey: string; content: string; isActive?: boolean; locale?: string };

const field = 'rounded-xl border px-3 py-2';
const TABS: [string, string][] = [['faqs', 'Help questions'], ['templates', 'Message templates'], ['variants', 'Page text variants']];
function Alert({ error }: { error: unknown }) { return error ? <p role="alert" className="text-rose-700">{errorMessage(error)}</p> : null; }

function Faqs() {
  const qc = useQueryClient();
  const [category, setCategory] = useState('');
  const [f, setF] = useState({ question: '', answer: '', category: '' });
  const list = useQuery({ queryKey: ['faqs', category], queryFn: async () => (await client.get<{ faqs: Faq[] }>('/api/faqs', { params: { category: category || undefined } })).data.faqs });
  const save = useMutation({
    mutationFn: () => client.post('/api/faqs', { question: f.question.trim(), answer: f.answer.trim(), category: f.category.trim() || undefined, isActive: true }),
    onSuccess: () => { setF({ question: '', answer: '', category: '' }); void qc.invalidateQueries({ queryKey: ['faqs'] }); }
  });
  const categories = Array.from(new Set((list.data ?? []).map((q) => q.category).filter(Boolean))) as string[];
  return (
    <div className="space-y-4">
      <form className="grid gap-2 rounded-xl border p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input className={field} aria-label="Question" placeholder="Question" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} />
        <textarea className={field} aria-label="Answer" placeholder="Answer" rows={3} value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} />
        <div className="flex flex-wrap gap-2">
          <input className={`${field} min-w-0 flex-1`} aria-label="Category" placeholder="Category, e.g. Booking" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
          <Button type="submit" disabled={!f.question.trim() || !f.answer.trim() || save.isPending}>Add question</Button>
        </div>
        <Alert error={save.error} />
      </form>
      <label className="text-sm">Show
        <select className={`${field} ml-2`} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Every category</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <Alert error={list.error} />
      <ul className="space-y-2">
        {list.data?.map((q) => (
          <li key={q.id} className="card p-4">
            <p className="font-medium">{q.question} {q.category && <span className="text-sm font-normal text-slate-500">· {q.category}</span>}</p>
            <p className="whitespace-pre-line text-slate-700">{q.answer}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Templates() {
  const qc = useQueryClient();
  const blank = { code: '', channel: 'EMAIL', name: '', subject: '', body: '', locale: 'en_IN', enabled: true };
  const [f, setF] = useState(blank);
  const [test, setTest] = useState({ code: '', destination: '' });
  const list = useQuery({ queryKey: ['templates'], queryFn: async () => (await client.get<Template[] | { templates: Template[] }>('/api/notifications/templates')).data });
  const templates = Array.isArray(list.data) ? list.data : list.data?.templates ?? [];
  const save = useMutation({
    mutationFn: () => client.post('/api/notifications/templates', { ...f, code: f.code.trim().toUpperCase() }),
    onSuccess: () => { setF(blank); void qc.invalidateQueries({ queryKey: ['templates'] }); }
  });
  const send = useMutation({
    mutationFn: () => {
      const t = templates.find((x) => x.code === test.code);
      return client.post('/api/notifications/send', { channel: t?.channel ?? 'EMAIL', templateCode: test.code, destination: test.destination.trim(), variables: {} });
    }
  });
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Texts for emails, SMS and WhatsApp. Use {'{{name}}'} style placeholders where the message fills in details.</p>
      <ul className="space-y-2">
        {templates.map((t) => (
          <li key={t.id} className="card flex flex-wrap items-start justify-between gap-2 p-4">
            <div className="min-w-0">
              <p className="font-mono font-semibold">{t.code} <span className="font-sans text-sm font-normal text-slate-500">· {t.channel.toLowerCase()}{t.enabled === false ? ' · off' : ''}</span></p>
              {t.subject && <p className="text-sm font-medium">{t.subject}</p>}
              <p className="line-clamp-2 whitespace-pre-line break-words text-sm text-slate-700">{t.body}</p>
            </div>
            <Button variant="secondary" onClick={() => setF({ code: t.code, channel: t.channel, name: t.name ?? '', subject: t.subject ?? '', body: t.body, locale: t.locale ?? 'en_IN', enabled: t.enabled !== false })}>Edit</Button>
          </li>
        ))}
      </ul>
      <form className="grid gap-2 rounded-xl border p-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input className={field} aria-label="Code" placeholder="CODE" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        <select className={field} aria-label="Channel" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>
          <option value="EMAIL">Email</option><option value="SMS">SMS</option><option value="WHATSAPP">WhatsApp</option><option value="PUSH">App</option>
        </select>
        <input className={field} aria-label="Name" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className={`${field} sm:col-span-3`} aria-label="Subject" placeholder="Subject (email)" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
        <textarea className={`${field} sm:col-span-3`} aria-label="Body" placeholder="Message" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> On</label>
        <div className="sm:col-span-2"><Button type="submit" disabled={!f.code.trim() || !f.body.trim() || save.isPending}>Save template</Button></div>
        <div className="sm:col-span-3"><Alert error={save.error ?? list.error} /></div>
      </form>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
        <select className={field} aria-label="Template to test" value={test.code} onChange={(e) => setTest({ ...test, code: e.target.value })}>
          <option value="">Send a test of…</option>{templates.map((t) => <option key={t.id} value={t.code}>{t.code}</option>)}
        </select>
        <input className={`${field} min-w-0 flex-1`} aria-label="Send to" placeholder="Your email or mobile" value={test.destination} onChange={(e) => setTest({ ...test, destination: e.target.value })} />
        <Button type="submit" variant="secondary" disabled={!test.code || !test.destination.trim() || send.isPending}>Send test</Button>
      </form>
      {send.isSuccess && <p role="status" className="text-emerald-700">Test sent.</p>}
      <Alert error={send.error} />
    </div>
  );
}

function Variants() {
  const qc = useQueryClient();
  const [key, setKey] = useState('');
  const [f, setF] = useState({ experimentKey: '', variantKey: '', content: '', locale: 'en_IN' });
  const list = useQuery({ queryKey: ['variants', key], queryFn: async () => (await client.get<{ variants?: Variant[] } | Variant[]>('/api/content-variants', { params: { experimentKey: key || undefined } })).data });
  const variants = Array.isArray(list.data) ? list.data : list.data?.variants ?? [];
  const save = useMutation({
    mutationFn: () => client.post('/api/content-variants', { ...f, isActive: true }),
    onSuccess: () => { setF({ ...f, variantKey: '', content: '' }); void qc.invalidateQueries({ queryKey: ['variants'] }); }
  });
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Alternative wording for a part of the site, to test which works better.</p>
      <input className={`${field} w-full`} aria-label="Filter by test name" placeholder="Filter by test name" value={key} onChange={(e) => setKey(e.target.value)} />
      <Alert error={list.error} />
      <ul className="space-y-2">
        {variants.map((v) => <li key={v.id} className="card p-3 text-sm"><span className="font-mono">{v.experimentKey}/{v.variantKey}</span> · {v.locale} · {v.content}</li>)}
      </ul>
      <form className="grid gap-2 rounded-xl border p-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input className={field} aria-label="Test name" placeholder="Test name, e.g. home_hero" value={f.experimentKey} onChange={(e) => setF({ ...f, experimentKey: e.target.value })} />
        <input className={field} aria-label="Variant" placeholder="Variant, e.g. B" value={f.variantKey} onChange={(e) => setF({ ...f, variantKey: e.target.value })} />
        <input className={field} aria-label="Language" placeholder="en_IN" value={f.locale} onChange={(e) => setF({ ...f, locale: e.target.value })} />
        <textarea className={`${field} sm:col-span-3`} aria-label="Text" placeholder="Text" rows={2} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} />
        <div className="sm:col-span-3"><Button type="submit" disabled={!f.experimentKey.trim() || !f.variantKey.trim() || !f.content.trim() || save.isPending}>Save variant</Button></div>
        <div className="sm:col-span-3"><Alert error={save.error} /></div>
      </form>
    </div>
  );
}

/** Admin › Help content & notifications. */
export default function ContentAdmin() {
  const [tab, setTab] = useState('faqs');
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
      <h1 className="text-3xl font-bold">Help content &amp; messages</h1>
      <nav aria-label="Content type" className="flex flex-wrap gap-2">
        {TABS.map(([v, t]) => (
          <button key={v} type="button" aria-pressed={tab === v} onClick={() => setTab(v)}
            className={`rounded-xl border px-4 py-2 ${tab === v ? 'bg-primary-700 text-white' : 'bg-white'}`}>{t}</button>
        ))}
      </nav>
      {tab === 'faqs' ? <Faqs /> : tab === 'templates' ? <Templates /> : <Variants />}
    </div>
  );
}
