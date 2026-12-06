export interface PublicTherapistProfile {
  category?: string | null;
  name?: string | null;
  bio?: string | null;
  experienceYears?: number | null;
}

export interface Spa {
  featured?: boolean;
  bookingMode?: 'INSTANT'|'REQUEST'|'ENQUIRY';
  id: string;
  name: string;
  address: string;
  description?: string;
  openTimeLocal?: string;
  closeTimeLocal?: string;
  workingDays?: string[];
  timezone?: string;
  maxAdvanceBookingDays?: number;
  city?: string;
  /** The neighbourhood within the city, from search results. */
  area?: string;
  /** The cheapest treatment's price, from search results. */
  startingPriceCents?: number;
  bookingOffer?: { code: string; serviceId: number; treatment: string; currency: string; minutes: number;
    priceCents: number; savingCents: number } | null;
  matchedTreatment?: { id: number; name: string; durationMinutes: number; priceCents: number; currency: string } | null;
  menuTreatment?: Spa['matchedTreatment'];
  googleRating?: { stars: number; count: number } | null;
  rating?: number;
  reviewCount?: number;
  coverImage?: string;
  /** The spa's own photos, cover first (spa page only). */
  images?: string[];
  distanceKm?: number;
  categories?: string[];
  phone?: string;
  email?: string;
  websiteUrl?: string;
  latitude?: number;
  longitude?: number;
  googlePlaceId?: string;
  googleListingLinked?: boolean;
  defaultCurrency?: string;
  amenities?: string[];
  publicTherapists?: PublicTherapistProfile[];
  therapistTypesAvailable?: string[];
}

export interface Service {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
  currency: string;
  minPersons?: number;
  maxPersons?: number;
  description?: string;
}
