import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { showToast } from '../../components/common/Toast';

export type RefundQuote = {
  paidOnline: boolean;
  paidCents: number;
  refundedCents: number;
  availableCents: number;
  currency: string;
  inProgress: boolean;
};

const money = (cents: number, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(cents / 100);

/** Gateway states in which a booking has money paid online that could go back. */
export const REFUNDABLE_STATES = ['CAPTURED', 'COMPLETED', 'PARTIALLY_REFUNDED'];

/** The owner sends back all or part of what a customer paid online, with a reason kept in the audit log. */
export default function OwnerRefund({ spa, booking }: { spa: string; booking: number }) {
  const api = `/api/owner/spas/${spa}/bookings/${booking}/refund`;
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Everything that can still go back, until the owner types another amount.
  const [typed, setAmount] = useState<string | null>(null);
  const quote = useQuery({
    queryKey: ['owner-refund', spa, booking],
    enabled: open,
    queryFn: async () => (await client.get<RefundQuote>(api)).data
  });
  const q = quote.data;
  const amount = typed ?? (q && q.availableCents > 0 ? (q.availableCents / 100).toFixed(2) : '');
  const cents = Math.round(Number(amount || 0) * 100);
  const problem =
    !q ? '' : !amount ? 'Enter an amount.' : !(cents > 0) ? 'Enter an amount above zero.'
      : cents > q.availableCents ? `You can refund up to ${money(q.availableCents, q.currency)}.` : '';
  const refund = useMutation({
    mutationFn: async (reason: string) => (await client.post(api, { amountCents: cents, reason })).data,
    onSuccess: async () => {
      setConfirming(false);
      setAmount(null);
      showToast(`Refund of ${money(cents, q?.currency)} started to the customer's original payment method.`, 'success');
      await qc.invalidateQueries({ queryKey: ['owner-refund', spa, booking] });
      await qc.invalidateQueries({ queryKey: ['desk', spa] });
    }
  });

  return (
    <details
      className="rounded-xl border p-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium text-primary-700">Refund online payment</summary>
      <div className="mt-3 space-y-3 text-sm">
        {quote.isPending && open && <p role="status">Checking the payment…</p>}
        {quote.isError && <p role="alert" className="text-rose-700">{errorMessage(quote.error)}</p>}
        {q && !q.paidOnline && <p>Nothing was paid online for this booking.</p>}
        {q && q.paidOnline && (
          <>
            <p>
              Paid online {money(q.paidCents, q.currency)}
              {q.refundedCents > 0 && ` · refunded ${money(q.refundedCents, q.currency)}`} · can refund{' '}
              <strong>{money(q.availableCents, q.currency)}</strong>
            </p>
            {q.inProgress ? (
              <p className="text-amber-800">A refund for this booking is already in progress.</p>
            ) : q.availableCents <= 0 ? (
              <p>This booking has been refunded in full.</p>
            ) : (
              <form
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!problem) {
                    refund.reset();
                    setConfirming(true);
                  }
                }}
              >
                <label className="block space-y-1">
                  <span>Amount ({q.currency})</span>
                  <input
                    className="w-full rounded-xl border px-3 py-2 sm:w-40"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <button
                  type="submit"
                  disabled={!!problem}
                  className="rounded-xl border border-rose-200 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  Refund…
                </button>
              </form>
            )}
            {amount && problem && <p className="text-rose-700">{problem}</p>}
            <p className="text-xs text-slate-500">Refunds come out of your next payout.</p>
          </>
        )}
      </div>
      <ConfirmDialog
        isOpen={confirming}
        title={`Refund ${money(cents, q?.currency)}?`}
        description="The money goes back to the customer's original payment method and comes out of your next payout. This can't be undone."
        confirmLabel="Refund"
        danger
        askReason
        reasonRequired
        busy={refund.isPending}
        error={refund.isError ? errorMessage(refund.error) : undefined}
        onConfirm={(reason) => refund.mutate(reason)}
        onClose={() => setConfirming(false)}
      />
    </details>
  );
}
