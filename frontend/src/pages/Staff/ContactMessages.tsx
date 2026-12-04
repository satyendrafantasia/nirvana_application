import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { CONTACT_TOPICS } from '../Static/ContactForm';

export type ContactMessage = {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  topic: string;
  message: string;
  createdAt: string;
  emailed: boolean | number;
  handledAt?: string | null;
  handledBy?: string | null;
};

type State = 'OPEN' | 'HANDLED';

const topicLabel = (topic: string) => CONTACT_TOPICS.find(([value]) => value === topic)?.[1] || topic;
const when = (value?: string | null) => (value ? new Date(value).toLocaleString() : '');

function MessageCard({ m, state }: { m: ContactMessage; state: State }) {
  const qc = useQueryClient();
  const mark = useMutation({
    mutationFn: async (handled: boolean) => client.put(`/api/admin/contact-messages/${m.id}/handled`, null, { params: { handled } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['contact-messages'] })
  });
  const replyLink = `mailto:${m.email}?subject=${encodeURIComponent('Re: your message to Nirvana Wellness')}`;
  return (
    <li className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900">{m.name}</h2>
          <p className="text-sm text-slate-600">
            <a className="underline" href={replyLink}>{m.email}</a>
            {m.phone && <> · <a className="underline" href={`tel:${m.phone.replace(/[^0-9+]/g, '')}`}>{m.phone}</a></>}
          </p>
        </div>
        <div className="text-right text-xs text-slate-500">
          <span className="inline-block rounded-full bg-primary-50 px-2 py-0.5 font-semibold text-primary-700">{topicLabel(m.topic)}</span>
          <p className="mt-1">{when(m.createdAt)}</p>
          {!m.emailed && <p>Not emailed (email is off)</p>}
        </div>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{m.message}</p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {state === 'OPEN' ? (
          <>
            <Button as="a" href={replyLink} variant="secondary" size="sm">Reply by email</Button>
            <Button size="sm" disabled={mark.isPending} onClick={() => mark.mutate(true)}>
              {mark.isPending ? 'Saving…' : 'Mark handled'}
            </Button>
          </>
        ) : (
          <>
            <span className="text-slate-600">Handled {when(m.handledAt)}{m.handledBy ? ` by ${m.handledBy}` : ''}</span>
            <Button variant="ghost" size="sm" disabled={mark.isPending} onClick={() => mark.mutate(false)}>Reopen</Button>
          </>
        )}
        {mark.isError && <span role="alert" className="text-rose-700">{errorMessage(mark.error)}</span>}
      </div>
    </li>
  );
}

/** Messages sent from the public Contact us page. Staff reply by email and mark each one handled. */
export default function ContactMessages() {
  const [state, setState] = useState<State>('OPEN');
  const [page, setPage] = useState(0);
  const messages = useQuery({
    queryKey: ['contact-messages', state, page],
    queryFn: async () => (await client.get<ContactMessage[]>('/api/admin/contact-messages', { params: { state, page } })).data
  });
  const choose = (next: State) => {
    setState(next);
    setPage(0);
  };
  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Contact messages</h1>
        <p className="text-sm text-slate-600">Messages from the public Contact us page. Reply by email, then mark each one handled.</p>
      </header>
      <div role="tablist" aria-label="Message status" className="flex gap-2">
        {(['OPEN', 'HANDLED'] as const).map((s) => (
          <Button key={s} role="tab" aria-selected={state === s} size="sm" variant={state === s ? 'primary' : 'secondary'} onClick={() => choose(s)}>
            {s === 'OPEN' ? 'Open' : 'Handled'}
          </Button>
        ))}
      </div>
      {messages.isLoading && <p>Loading messages…</p>}
      {messages.isError && <p role="alert" className="text-rose-700">{errorMessage(messages.error)}</p>}
      {messages.data && messages.data.length === 0 && (
        <p className="text-slate-600">{state === 'OPEN' ? 'No open messages. All caught up.' : 'No handled messages yet.'}</p>
      )}
      {messages.data && messages.data.length > 0 && (
        <ul className="space-y-3">
          {messages.data.map((m) => <MessageCard key={m.id} m={m} state={state} />)}
        </ul>
      )}
      {(page > 0 || (messages.data?.length ?? 0) >= 40) && (
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
          <Button variant="secondary" size="sm" disabled={(messages.data?.length ?? 0) < 40} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      )}
    </main>
  );
}
