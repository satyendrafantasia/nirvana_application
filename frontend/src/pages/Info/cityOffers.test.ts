import { describe, expect, it } from 'vitest';
import { groupOffers, offersUrl, displayCity, type CityOffer } from './cityOffers';

const sample = (spaId: number, cap = 50000): CityOffer => ({
  coupon: { code: 'SPA' + spaId, spaId, spaName:'Spa '+spaId, discountType:'PERCENTAGE', percentOff:20,
    validTo:'2030-12-31', someTreatmentsOnly:true, maxDiscountCents:cap },
  treatments:[{id:spaId, name:'Deep Tissue Massage', minutes:60, priceCents:200000, offerPriceCents:160000, currency:'INR'}]
});
describe('local offers', () => {
  it('counts distinct spas and keeps caps and treatment variants accurate', () => {
    const groups = groupOffers([sample(1),sample(1),sample(2),sample(3,10000)]);
    expect(groups).toHaveLength(2);
    expect(groups[0].spas.size).toBe(2);
    expect(groups[0].spas.get(1)).toHaveLength(1);
    expect(groups[1].conditions).toEqual(['Up to ₹100']);
    const params = new URL(offersUrl('Gurugram',groups[0].key),'https://example.test').searchParams;
    expect(params.get('city')).toBe('Gurugram');
    expect(params.get('offer')).toBe(groups[0].key);
  });
  it('recognizes city aliases without treating all of Delhi NCR as one city', () => {
    expect(displayCity('Gurgaon')).toBe('Gurugram');
    expect(displayCity('New Delhi')).toBe('Delhi');
    expect(displayCity('Noida')).toBe('Noida');
    expect(displayCity(null)).toBe('');
  });
});
