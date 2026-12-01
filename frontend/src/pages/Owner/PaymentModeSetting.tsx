import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import { showToast } from '../../components/common/Toast';

export type PaymentModeValue = 'BOTH' | 'ONLINE' | 'AT_SPA';
export type PaymentModeOptions = { online: boolean; offline: boolean; mode: PaymentModeValue };

export const PAYMENT_MODES: { value: PaymentModeValue; title: string; note: string }[] = [
  { value: 'BOTH', title: 'Online or at the spa', note: 'Customers choose at checkout.' },
  { value: 'ONLINE', title: 'Online only', note: 'Customers pay when they book. Fewer no-shows.' },
  { value: 'AT_SPA', title: 'At the spa only', note: 'Customers book now and pay when they visit.' }
];

/** How customers pay for the bookings they make themselves. Desk bookings and package sessions aren't affected. */
export default function PaymentModeSetting({ spa }: { spa: string }) {
  const api = `/api/owner/spas/${spa}/payment-modes`;
  const qc = useQueryClient();
  const current = useQuery({
    queryKey: ['owner-payment-modes', spa],
    queryFn: async () => (await client.get<PaymentModeOptions>(api)).data
  });
  // The saved choice until the owner picks another.
  const [picked, setMode] = useState<PaymentModeValue | null>(null);
  const mode = picked ?? current.data?.mode ?? 'BOTH';
  const save = useMutation({
    mutationFn: async () => (await client.put<PaymentModeOptions>(api, { mode })).data,
    onSuccess: (data) => {
      setMode(null);
      qc.setQueryData(['owner-payment-modes', spa], data);
      void qc.invalidateQueries({ queryKey: ['payment-options', Number(spa)] });
      showToast('Payment options saved.', 'success');
    }
  });

  return (
    <section className="card space-y-4 p-5" aria-labelledby={`payment-modes-${spa}`}>
      <div>
        <h2 id={`payment-modes-${spa}`} className="text-xl font-semibold">How customers pay</h2>
        <p className="text-sm text-slate-600">
          Applies to bookings customers make on Nirvana. Walk-ins, phone bookings and package sessions aren't affected.
        </p>
      </div>
      {current.isPending && <p role="status">Loading payment options…</p>}
      {current.isError && <p role="alert" className="text-rose-700">{errorMessage(current.error)}</p>}
      {current.data && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <fieldset className="grid gap-2 sm:grid-cols-3">
            <legend className="sr-only">Payment options</legend>
            {PAYMENT_MODES.map((m) => (
              <label
                key={m.value}
                className={`flex cursor-pointer items-start gap-2 rounded-xl border-2 p-3 ${mode === m.value ? 'border-primary-700 bg-primary-50' : 'border-slate-200'}`}
              >
                <input
                  type="radio"
                  name={`payment-mode-${spa}`}
                  className="mt-1"
                  value={m.value}
                  checked={mode === m.value}
                  onChange={() => setMode(m.value)}
                />
                <span>
                  <span className="block font-medium">{m.title}</span>
                  <span className="block text-sm text-slate-600">{m.note}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {save.isError && <p role="alert" className="text-sm text-rose-700">{errorMessage(save.error)}</p>}
          <Button type="submit" disabled={save.isPending || mode === current.data.mode}>
            {save.isPending ? 'Saving…' : 'Save payment options'}
          </Button>
        </form>
      )}
    </section>
  );
}
