import { describe, expect, it } from 'vitest';
import { minQtyNote, pickPrices, regionalOffers, servesRegion, PH_REGIONS, type PriceEntry, type SupplierArea } from '../src/index.js';

const NCR: SupplierArea = { island: 'luzon', regions: ['NCR'], nationwide: false };
const CEBU: SupplierArea = { island: 'visayas', regions: ['VII'], nationwide: false };
const VISAYAS: SupplierArea = { island: 'visayas', regions: [], nationwide: false };
const ALL: SupplierArea = { island: 'luzon', regions: ['NCR'], nationwide: true };
const offer = (itemId: string, supplier: string, price: number, area?: SupplierArea): PriceEntry => ({
  itemId,
  description: itemId,
  unitPricePhp: price,
  supplier,
  priceDate: '2026-12-01',
  ...(area ? { area } : {}),
});

describe('supplier regions', () => {
  it('has the 18 PSA regions, NIR included', () => {
    expect(PH_REGIONS).toHaveLength(18);
    expect(PH_REGIONS.map((r) => r.code)).toContain('NIR');
    expect(PH_REGIONS.map((r) => r.code)).toContain('BARMM');
  });

  it('serves a region it lists, its whole island group when it lists none, and everything when nationwide', () => {
    expect(servesRegion(NCR, 'NCR')).toBe(true);
    expect(servesRegion(NCR, 'IV-A')).toBe(false);
    expect(servesRegion(NCR, 'VII')).toBe(false);
    expect(servesRegion(VISAYAS, 'NIR')).toBe(true);
    expect(servesRegion(VISAYAS, 'XI')).toBe(false);
    expect(servesRegion(ALL, 'XI')).toBe(true);
    expect(servesRegion({ island: null, regions: [], nationwide: false }, 'NCR')).toBe(false);
    expect(servesRegion(NCR, null)).toBe(true);
  });

  it('a Cebu job takes the Cebu price even when Manila is cheaper', () => {
    const offers = [offer('panel', 'Manila Solar', 6000, NCR), offer('panel', 'Cebu Solar', 6500, CEBU)];
    const picked = pickPrices(regionalOffers(offers, 'VII'));
    expect(picked[0]!.supplier).toBe('Cebu Solar');
    expect(picked[0]!.shipFrom).toBeUndefined();
    // A Manila job still gets the Manila price.
    expect(pickPrices(regionalOffers(offers, 'NCR'))[0]!.supplier).toBe('Manila Solar');
  });

  it('falls back to another region only when no local supplier has the item, and flags shipping', () => {
    const offers = [offer('panel', 'Cebu Solar', 6500, CEBU), offer('battery', 'Manila Solar', 90000, NCR)];
    const picked = pickPrices(regionalOffers(offers, 'XI'));
    const battery = picked.find((p) => p.itemId === 'battery')!;
    expect(battery.shipFrom).toBe('Luzon (NCR)');
    expect(minQtyNote(battery, 1)).toEqual({ note: "From Luzon (NCR), add shipping: no supplier in this job's region has it." });
    // Within the Visayas the Cebu panel is local.
    expect(pickPrices(regionalOffers(offers, 'VII')).find((p) => p.itemId === 'panel')!.shipFrom).toBeUndefined();
  });

  it('leaves offers unchanged without a job region (doc 04 and older saves)', () => {
    const offers = [offer('panel', 'Manila Solar', 6000, NCR)];
    expect(regionalOffers(offers, undefined)).toBe(offers);
    expect(regionalOffers(offers, '')).toBe(offers);
  });
});
