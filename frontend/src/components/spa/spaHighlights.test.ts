import { describe, expect, it } from 'vitest';
import { clockTime, spaHighlights, VISIT_TIPS } from './spaHighlights';
import type { Spa } from '../../types/spa';

const spa = (extra: Partial<Spa> & { locality?: string } = {}): Spa => ({ id: '7', name: 'Lotus', address: '1 Lane', ...extra });

describe('spa highlights', () => {
  it('builds each reason from the spa’s own details', () => {
    const items = spaHighlights(
      spa({
        rating: 4.64, reviewCount: 1200, openTimeLocal: '09:00:00', closeTimeLocal: '20:30', workingDays: ['MONDAY', 'TUESDAY'],
        amenities: ['Shower', 'Herbal tea', 'Lockers', 'Parking'], locality: 'Indiranagar',
        publicTherapists: [{}, {}] as Spa['publicTherapists']
      }),
      [{ id: '1', name: 'Swedish', price: 2000, durationMinutes: 60 }, { id: '2', name: 'Thai', price: 1499.5, durationMinutes: 60 }] as never
    );
    expect(items.map((i) => i.title)).toEqual([
      '2 therapists to choose from', 'Rated 4.6 by guests', 'Open 2 days a week', 'Thoughtful amenities',
      '2 treatments to choose from', 'In Indiranagar'
    ]);
    expect(items[1].text).toContain('1,200 ratings');
    expect(items[2].text).toBe('From 9:00 am to 8:30 pm, Mon, Tue.');
    expect(items[3].text).toBe('Shower, Herbal tea, Lockers and 1 more.');
    expect(items[4].text).toContain('₹1,499.50');
  });

  it('leaves out what the spa has not given, so a bare spa has only its location', () => {
    expect(spaHighlights(spa()).map((i) => i.title)).toEqual(['Easy to find']);
  });

  it('formats times and has four visit tips with photos', () => {
    expect([clockTime('00:15'), clockTime('12:00:00'), clockTime('late')]).toEqual(['12:15 am', '12:00 pm', 'late']);
    expect(VISIT_TIPS).toHaveLength(4);
    expect(VISIT_TIPS.every((t) => t.photo > 0)).toBe(true);
  });
});
