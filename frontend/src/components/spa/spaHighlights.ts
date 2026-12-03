import type { Feature } from '../common/FeatureBand';
import type { Service, Spa } from '../../types/spa';

/** Stock photos (Pexels license) for the reasons on a spa's page and the visit tips. */
const PHOTOS = {
  therapists: 5793781, // a therapist easing a guest's shoulder
  rating: 6634892, // two guests in robes, smiling
  hours: 38945009, // lit candles
  amenities: 22598409, // a folded robe and towels
  treatments: 39344587, // a tray of oils, towels and flowers
  location: 17640383 // a calm spa interior
};

/** "10:00" or "10:00:00" as "10:00 am"; anything else as it is. */
export function clockTime(value?: string) {
  const m = value?.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return value ?? '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

const DAYS = 7;
/** "MONDAY" as "Mon". */
const shortDay = (day: string) => day.slice(0, 1).toUpperCase() + day.slice(1, 3).toLowerCase();

/**
 * Reasons to choose this spa, each from its own details on Nirvana. A reason is left out when the
 * spa has not given what it rests on, so nothing here is invented.
 */
export function spaHighlights(spa: Spa & { locality?: string }, services: Service[] = []): Feature[] {
  const items: Feature[] = [];
  const team = spa.publicTherapists?.length ?? 0;
  if (team > 0) items.push({
    title: team === 1 ? 'Meet your therapist first' : `${team} therapists to choose from`,
    text: team === 1
      ? 'Read their profile, skills and experience before your visit.'
      : 'Read each therapist’s profile and pick who looks after you when you book.',
    photo: PHOTOS.therapists
  });
  if (spa.rating != null && spa.reviewCount) items.push({
    title: `Rated ${spa.rating.toFixed(1)} by guests`,
    text: `${spa.reviewCount.toLocaleString('en-IN')} ${spa.reviewCount === 1 ? 'rating' : 'ratings'} so far. Read what guests say in the reviews below.`,
    photo: PHOTOS.rating
  });
  if (spa.openTimeLocal && spa.closeTimeLocal) {
    const days = spa.workingDays?.length;
    items.push({
      title: !days || days >= DAYS ? 'Open every day' : `Open ${days} days a week`,
      text: `From ${clockTime(spa.openTimeLocal)} to ${clockTime(spa.closeTimeLocal)}${days && days < DAYS ? `, ${spa.workingDays!.map(shortDay).join(', ')}` : ''}.`,
      photo: PHOTOS.hours
    });
  }
  if (spa.amenities?.length) {
    const [a, b, c, ...rest] = spa.amenities;
    items.push({
      title: 'Thoughtful amenities',
      text: [a, b, c].filter(Boolean).join(', ') + (rest.length ? ` and ${rest.length} more.` : '.'),
      photo: PHOTOS.amenities
    });
  }
  if (services.length) {
    const from = Math.min(...services.map((t) => t.price));
    const price = from.toLocaleString('en-IN', { style: 'currency', currency: spa.defaultCurrency || 'INR',
      minimumFractionDigits: Number.isInteger(from) ? 0 : 2, maximumFractionDigits: Number.isInteger(from) ? 0 : 2 });
    items.push({
      title: services.length === 1 ? 'A treatment worth the trip' : `${services.length} treatments to choose from`,
      text: `From ${price}, each listed with its duration and price, so you know what to expect.`,
      photo: PHOTOS.treatments
    });
  }
  const place = spa.area || spa.locality || spa.city;
  items.push({
    title: place ? `In ${place}` : 'Easy to find',
    text: 'Directions and a map are at the bottom of this page.',
    photo: PHOTOS.location
  });
  return items.slice(0, 6);
}

/** Before and after a visit: general guidance that holds for any spa. */
export const VISIT_TIPS: Feature[] = [
  {
    title: 'Arrive a little early',
    text: 'Ten minutes gives you time to settle in and tell your therapist the pressure you like and any areas to avoid.',
    photo: 7365444 // guests in robes with tea in a spa lounge
  },
  {
    title: 'Drink some water',
    text: 'Have water as usual before and after your treatment. There is no need to drink a lot just before it.',
    photo: 4946942 // a guest in a towel drinking water
  },
  {
    title: 'Mention anything relevant',
    text: 'Tell the spa about injuries, recent procedures, pregnancy or a medical condition, so they can suggest what suits you.',
    photo: 8312795 // a therapist talking a treatment through with a guest
  },
  {
    title: 'Keep the rest of the day easy',
    text: 'A slow evening, light movement and an early night help the calm last a little longer.',
    photo: 6234109 // a guest in a robe with tea, resting
  }
];
