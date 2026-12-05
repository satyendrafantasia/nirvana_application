import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';

export type Offer = {
  code: string; discountType: 'PERCENTAGE' | 'FLAT'; percentOff?: number; amountOffCents?: number;
  maxDiscountCents?: number; minOrderCents?: number; validTo: string; someTreatmentsOnly: boolean;
  spaId: number; spaName: string; spaCity?: string;
};
export type OfferTreatment = { id: number; name: string; minutes: number; currency: string; priceCents: number; offerPriceCents: number | null };
export type CityOffer = { coupon: Offer; locality?: string; usesPerGuest?: number; treatments: OfferTreatment[] };
type Entry = { offer: CityOffer; treatment: OfferTreatment };
export type OfferGroup = { key: string; title: string; headline: string; conditions: string[]; spas: Map<number, Entry[]> };

export const money = (cents: number, currency = 'INR') => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2
}).format(cents / 100);

export function offerTerms(o: Offer, currency = 'INR') {
  const headline = o.discountType === 'PERCENTAGE' ? `${o.percentOff}% off` : `${money(o.amountOffCents ?? 0, currency)} off`;
  const conditions = [
    o.maxDiscountCents ? 'Up to ' + money(o.maxDiscountCents, currency) : '',
    o.minOrderCents ? 'Bookings of ' + money(o.minOrderCents, currency) + ' or more' : ''
  ].filter(Boolean);
  return { headline, terms: [...conditions, o.someTreatmentsOnly ? 'Selected treatments' : 'All treatments'] };
}

export function groupOffers(offers: CityOffer[]): OfferGroup[] {
  const groups = new Map<string, OfferGroup>();
  for (const offer of offers) {
    const c = offer.coupon;
    for (const treatment of offer.treatments) {
      const title = treatment.name.trim();
      const key = [title.toLowerCase(), c.discountType, c.percentOff ?? c.amountOffCents,
        c.maxDiscountCents ?? 0, c.minOrderCents ?? 0, offer.usesPerGuest ?? 0, treatment.currency].join('|');
      const {headline, terms} = offerTerms(c, treatment.currency);
      let group = groups.get(key);
      if (!group) {
        group = { key, title, headline, conditions: terms.slice(0, -1), spas: new Map() };
        groups.set(key, group);
      }
      const entries = group.spas.get(c.spaId) || [];
      if (!entries.some(e => e.treatment.id === treatment.id)) entries.push({ offer, treatment });
      group.spas.set(c.spaId, entries);
    }
  }
  return [...groups.values()].sort((a,b) => b.spas.size - a.spas.size || a.title.localeCompare(b.title));
}

export function useCityOffers(city: string) {
  return useQuery({ queryKey: ['public-offers', city], enabled: !!city, staleTime: 30000,
    queryFn: async () => (await client.get<CityOffer[]>('/api/offers', {params: {city}})).data,
    select: groupOffers });
}
export const offersUrl = (city: string, group?: string) =>
  '/offers?' + new URLSearchParams(group ? {city, offer:group} : {city}).toString();

export function displayCity(value?: string | null) {
  const city = value?.trim().slice(0,100) || '';
  if (/^(gurugram|gurgaon)$/i.test(city)) return 'Gurugram';
  if (/^(new delhi|delhi)$/i.test(city)) return 'Delhi';
  return city;
}
const cityListeners = new Set<() => void>();
let sessionCity = '';
let homepageCity = '';

export function rememberCity(value: string) {
  const city = displayCity(value);
  if (!city || city === lastCity()) return;
  sessionCity = city;
  try { sessionStorage.setItem('nirvana.offerCity', city); } catch { /* Keep the city in memory. */ }
  cityListeners.forEach(notify => notify());
}

export function lastCity() {
  try { return displayCity(sessionStorage.getItem('nirvana.offerCity')) || sessionCity; } catch { return sessionCity; }
}

// A detected or profile city can change. Only an explicitly browsed city is saved for the tab.
export function setHomepageCity(value: string) {
  if (homepageCity === value) return;
  homepageCity = value;
  cityListeners.forEach(notify => notify());
}

function subscribeCity(notify: () => void) {
  cityListeners.add(notify);
  return () => { cityListeners.delete(notify); };
}

export function useOffersMenuCity() {
  return useSyncExternalStore(subscribeCity, () => lastCity() || homepageCity, () => '');
}
