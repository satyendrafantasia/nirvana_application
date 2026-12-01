import { useQuery } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';

export type SwapCandidate = { id: number; name: string; type?: string; sameType: boolean };

/** Appointments whose therapist can still be changed: booked or checked in, and not yet over. */
export const canChangeTherapist = (b: { status: string; endUtc: string }, now = Date.now()) =>
  (b.status === 'CONFIRMED' || b.status === 'ARRIVED') && Date.parse(b.endUtc) > now;

/**
 * Who can take this appointment instead: working then, free for the whole appointment and offering the treatment.
 * A therapist of another type than the guest asked for needs the guest's agreement first.
 */
export default function TherapistPicker({
  spa,
  booking,
  value,
  agreed,
  onChange,
  onAgree,
  inputClass
}: {
  spa: string;
  booking: number;
  value: string;
  agreed: boolean;
  onChange: (id: string) => void;
  onAgree: (agreed: boolean) => void;
  inputClass: string;
}) {
  const candidates = useQuery({
    queryKey: ['desk', spa, 'swap-candidates', booking],
    queryFn: async () =>
      (await client.get<SwapCandidate[]>(`/api/owner/spas/${spa}/desk/bookings/${booking}/therapist/candidates`)).data
  });
  const chosen = candidates.data?.find((c) => String(c.id) === value);
  if (candidates.isPending) return <p role="status">Finding who is free…</p>;
  if (candidates.isError) return <p role="alert">{errorMessage(candidates.error)}</p>;
  if (!candidates.data.length)
    return <p>No other therapist is working, free for this whole appointment and offering this treatment.</p>;
  return (
    <div className="space-y-2">
      <label className="grid">
        New therapist
        <select className={inputClass} value={value} required onChange={(e) => { onChange(e.target.value); onAgree(false); }}>
          <option value="">Select therapist</option>
          {candidates.data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.type ? ` · ${c.type}` : ''}
              {c.sameType ? '' : ' (different type)'}
            </option>
          ))}
        </select>
      </label>
      {chosen && !chosen.sameType && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => onAgree(e.target.checked)} />
          <span>The guest asked for a different therapist type and has agreed to this change.</span>
        </label>
      )}
      <p className="text-sm text-slate-600">The time, room and price stay the same. Guests who chose their therapist are emailed.</p>
    </div>
  );
}

/** Whether the chosen therapist can be confirmed: someone is picked, and a type change is agreed. */
export const therapistChoiceReady = (candidates: SwapCandidate[] | undefined, value: string, agreed: boolean) => {
  const chosen = candidates?.find((c) => String(c.id) === value);
  return !!chosen && (chosen.sameType || agreed);
};
