import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TherapistPicker, { canChangeTherapist, therapistChoiceReady, type SwapCandidate } from './TherapistPicker';

const candidates: SwapCandidate[] = [
  { id: 4, name: 'Meera', type: 'Ayurveda', sameType: true },
  { id: 9, name: 'Ravi', type: 'Deep tissue', sameType: false }
];

const render = (props: Partial<React.ComponentProps<typeof TherapistPicker>>, data?: SwapCandidate[]) => {
  const client = new QueryClient();
  if (data) client.setQueryData(['desk', '1', 'swap-candidates', 42], data);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <TherapistPicker spa="1" booking={42} value="" agreed={false} onChange={() => undefined} onAgree={() => undefined}
        inputClass="x" {...props} />
    </QueryClientProvider>
  );
};

describe('changing the therapist on an appointment', () => {
  it('is offered for booked or checked-in appointments that have not ended', () => {
    const now = Date.parse('2026-12-02T10:00:00Z');
    expect(canChangeTherapist({ status: 'CONFIRMED', endUtc: '2026-12-02T11:00:00Z' }, now)).toBe(true);
    expect(canChangeTherapist({ status: 'ARRIVED', endUtc: '2026-12-02T10:30:00Z' }, now)).toBe(true);
    expect(canChangeTherapist({ status: 'CONFIRMED', endUtc: '2026-12-02T09:00:00Z' }, now)).toBe(false);
    expect(canChangeTherapist({ status: 'CANCELLED', endUtc: '2026-12-02T11:00:00Z' }, now)).toBe(false);
    expect(canChangeTherapist({ status: 'COMPLETED', endUtc: '2026-12-02T11:00:00Z' }, now)).toBe(false);
  });

  it('lists who is free and marks a different type', () => {
    const html = render({}, candidates);
    expect(html).toContain('Meera · Ayurveda');
    expect(html).toContain('Ravi · Deep tissue (different type)');
    expect(html).toContain('time, room and price stay the same');
    expect(html).not.toContain('has agreed to this change');
  });

  it('asks for the guest’s agreement before a different type', () => {
    const html = render({ value: '9' }, candidates);
    expect(html).toContain('has agreed to this change');
    expect(therapistChoiceReady(candidates, '9', false)).toBe(false);
    expect(therapistChoiceReady(candidates, '9', true)).toBe(true);
    expect(therapistChoiceReady(candidates, '4', false)).toBe(true);
    expect(therapistChoiceReady(candidates, '', false)).toBe(false);
    expect(therapistChoiceReady(undefined, '4', false)).toBe(false);
  });

  it('says so when nobody can take over', () => {
    expect(render({}, [])).toContain('No other therapist is working');
    expect(render({})).toContain('Finding who is free');
  });
});
