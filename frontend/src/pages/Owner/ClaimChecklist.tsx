import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

export type ChecklistSteps = Record<StepKey, boolean>;
type StepKey = 'menu' | 'therapists' | 'hours' | 'photos' | 'paymentModes' | 'payouts' | 'notifications';
type Checklist = { eligible: boolean; steps?: ChecklistSteps };

/** What a spa imported from Google Maps came with, and where its new owner changes it. */
export const STEPS: { key: StepKey; title: string; detail: string; to?: string; manual?: boolean }[] = [
  { key: 'menu', title: 'Replace the starter menu', detail: 'We listed standard massages at standard prices. Edit or replace each one with your own.', to: '/owner/services' },
  { key: 'therapists', title: 'Replace the placeholder therapists', detail: 'Rename “Therapist 1” to “Therapist 5” to your team, or remove them.', to: '/owner/therapists' },
  { key: 'hours', title: 'Set your opening hours', detail: 'Guests can book 11 am to 9 pm every day until you change it.', to: '/owner/availability', manual: true },
  { key: 'photos', title: 'Add your photos', detail: 'Your own photos replace the one from Google Maps.', to: '/owner/photos' },
  { key: 'paymentModes', title: 'Choose how guests pay', detail: 'Online, at the spa, or both.', to: '/owner/settings', manual: true },
  { key: 'payouts', title: 'Add your bank account for payouts', detail: 'Needed before we can pay out online payments to you.', to: '/owner/payouts' },
  { key: 'notifications', title: 'Turn on booking notifications', detail: 'Get new bookings in this browser as well as by SMS. Use the switch below.' }
];

export function ChecklistView({
  spa,
  steps,
  onTick,
  ticking,
  error
}: {
  spa: string;
  steps: ChecklistSteps;
  onTick: (step: StepKey) => void;
  ticking?: boolean;
  error?: string;
}) {
  const done = STEPS.filter((s) => steps[s.key]).length;
  if (done === STEPS.length) return null;
  const spaQuery = '?spa=' + encodeURIComponent(spa);
  return (
    <section className="card space-y-4 p-5" aria-labelledby="claim-checklist">
      <div>
        <h2 id="claim-checklist" className="text-lg font-semibold">Make this spa yours</h2>
        <p className="text-sm text-slate-600">
          {done} of {STEPS.length} done. Your spa is already live, so guests see these settings now.
        </p>
      </div>
      <ol className="space-y-3">
        {STEPS.map((step) => (
          <li key={step.key} className="flex items-start gap-3" data-done={steps[step.key] ? 'true' : 'false'}>
            <span aria-hidden="true" className={steps[step.key] ? 'text-green-700' : 'text-slate-400'}>
              {steps[step.key] ? '✓' : '○'}
            </span>
            <div className="min-w-0 flex-1">
              <p className={steps[step.key] ? 'font-medium text-slate-500 line-through' : 'font-medium'}>
                {step.to && !steps[step.key] ? (
                  <Link className="underline" to={step.to + spaQuery}>
                    {step.title}
                  </Link>
                ) : (
                  step.title
                )}
                <span className="sr-only">{steps[step.key] ? ' (done)' : ' (to do)'}</span>
              </p>
              {!steps[step.key] && <p className="text-sm text-slate-600">{step.detail}</p>}
            </div>
            {step.manual && !steps[step.key] && (
              <Button size="sm" variant="ghost" disabled={ticking} onClick={() => onTick(step.key)}>
                Done
              </Button>
            )}
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </section>
  );
}

/** First steps for the new owner of a spa taken over from an import; hidden for every other spa. */
export default function ClaimChecklist({ spa }: { spa: string }) {
  const qc = useQueryClient();
  const key = ['claim-checklist', spa];
  const checklist = useQuery({
    queryKey: key,
    queryFn: async () => (await client.get<Checklist>(`/api/owner/spas/${encodeURIComponent(spa)}/claim-checklist`)).data
  });
  const tick = useMutation({
    mutationFn: async (step: StepKey) => client.post(`/api/owner/spas/${encodeURIComponent(spa)}/claim-checklist/${step}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key })
  });
  if (!checklist.data?.eligible || !checklist.data.steps) return null;
  return (
    <ChecklistView
      spa={spa}
      steps={checklist.data.steps}
      onTick={(step) => tick.mutate(step)}
      ticking={tick.isPending}
      error={tick.isError ? errorMessage(tick.error) : undefined}
    />
  );
}
