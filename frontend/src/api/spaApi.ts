import client from './client';
import { Service, Spa } from '../types/spa';
interface SpaWire {
  id: number;
  name: string;
  city?: string;
  formattedAddress?: string;
  addressLine1?: string;
  /** Search results: the full address and the neighbourhood within the city. */
  address?: string;
  area?: string;
  bookingOffer?: Spa['bookingOffer'];
  startingPriceCents?: number;
  ratingAvg?: number;
  ratingCount?: number;
  thumbnailImageUrl?: string;
  heroImageUrl?: string;
  images?: string[];
  distanceKm?: number;
  description?: string;
  openTimeLocal?: string;
  closeTimeLocal?: string;
  workingDays?: string[];
  timezone?: string;
  maxAdvanceBookingDays?: number;
  phone?: string;
  email?: string;
  websiteUrl?: string;
  latitude?: number;
  longitude?: number;
  googlePlaceId?: string;
  googleListingLinked?: boolean;
  defaultCurrency?: string;
  amenities?: string[];
  publicTherapists?: Spa['publicTherapists'];
  therapistTypesAvailable?: string[];
}
const spaView = (s: SpaWire): Spa => ({
  ...s,
  id: String(s.id),
  address: s.formattedAddress || s.addressLine1 || s.address || s.city || '',
  rating: s.ratingAvg,
  reviewCount: s.ratingCount,
  coverImage: s.heroImageUrl || s.thumbnailImageUrl
});
export const searchSpas = async (params: Record<string, string | number | undefined>) => {
  const { data } = await client.get<{ content: SpaWire[] }>('/api/spas/search', { params });
  return data.content.map(spaView);
};
/** One page of search results, with the total so the page can offer more. */
export const searchSpasPage = async (params: Record<string, string | number | undefined>) => {
  const { data } = await client.get<{
    content: SpaWire[]; page: number; totalElements: number; totalPages: number; city?: string | null; location?: string | null; note?: string | null;
  }>('/api/spas/search', { params });
  return {
    spas: data.content.map(spaView), page: data.page, total: data.totalElements, totalPages: data.totalPages,
    // Where the search looked ("Sector 46, Gurgaon"), and a note when it showed the whole city instead.
    ...(data.city ? { city: data.city } : {}), location: data.location ?? undefined, note: data.note ?? undefined
  };
};
export const getSpaDetails = async (id: string) =>
  spaView((await client.get<SpaWire>(`/api/spas/${id}`)).data);
export const getSpaServices = async (id: string): Promise<Service[]> => {
  const { data } = await client.get<
    Array<{
      id: number;
      name: string;
      durationMinutes: number;
      priceCents?: number;
      basePriceCents: number;
      currency: string;
      description?: string;
      isActive: boolean;
      isVisibleOnMarketplace: boolean;
      minPersons?: number;
      maxPersons?: number;
    }>
  >(`/api/spas/${id}/services`);
  return data
    .filter((s) => s.isActive && s.isVisibleOnMarketplace)
    .map((s) => ({ ...s, id: String(s.id), price: (s.priceCents ?? s.basePriceCents) / 100 }));
};
