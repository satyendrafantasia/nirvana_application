import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RateVisit from './RateVisit';
import { ReviewReply } from '../../pages/Owner/OwnerReviews';
import { ReviewCards } from '../spa/SpaProfile';

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe('rating a visit', () => {
  it('offers to rate a finished visit, and opens straight away from the email link', () => {
    expect(render(<RateVisit bookingId={7} spaName="Lotus Spa" />)).toContain('Rate your visit');
    const open = render(<RateVisit bookingId={7} spaName="Lotus Spa" open />);
    expect(open).toContain('How was your visit to Lotus Spa?');
    expect(open).toContain('role="radiogroup"');
    expect(open.match(/role="radio"/g)).toHaveLength(5);
    expect(open).toMatch(/disabled=""[^>]*>Post review/);
    expect(open).toContain('first name and last initial');
  });
  it('shows the rating already given, with the spa reply', () => {
    const html = render(
      <RateVisit bookingId={7} spaName="Lotus Spa"
        review={{ id: 1, bookingId: 7, spaId: 3, rating: 4, text: 'Calm and on time.', replyText: 'Thank you!' }} />
    );
    expect(html).toContain('You rated this visit');
    expect(html).toContain('4 out of 5 stars');
    expect(html).toContain('Calm and on time.');
    expect(html).toContain('Reply from Lotus Spa');
    expect(html).not.toContain('Post review');
  });
});

describe('answering reviews', () => {
  it('lets the spa reply, and edit or remove a reply it already wrote', () => {
    const fresh = render(<ReviewReply spaId="3" review={{ id: 1, rating: 2, text: 'Waited 20 minutes.', reviewerName: 'Asha R.' }} />);
    expect(fresh).toContain('Asha R.');
    expect(fresh).toContain('>Reply<');
    const answered = render(<ReviewReply spaId="3" review={{ id: 1, rating: 2, replyText: 'Sorry about the wait.' }} />);
    expect(answered).toContain('Sorry about the wait.');
    expect(answered).toContain('Edit reply');
    expect(answered).toContain('Remove reply');
    expect(answered).toContain('only a rating');
  });
  it('shows the reply under the review on the spa page', () => {
    const html = renderToStaticMarkup(<ReviewCards reviews={[{ id: '1', rating: 5, text: 'Lovely', reply: 'See you again!' }]} />);
    expect(html).toContain('Reply from the spa');
    expect(html).toContain('See you again!');
  });
});
