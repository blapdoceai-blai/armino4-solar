import { describe, expect, it } from 'vitest';
import { effectiveTerms, laborBasis, laborFor, NO_RATES, permitsFor, priceSources, ratesFromRow, ratesToRow } from '../src/quote-terms';
import { defaultTerms } from '../src/state';

const rates = { laborPerKwpPhp: 5000, laborFixedPhp: 10000, laborPct: 0, permitsPhp: 15000, permitsPct: 0, updatedOn: '2026-11-29' };

describe('standard quote prices', () => {
  it('prefills labour by each option size and permits from the company rates', () => {
    const t = effectiveTerms(defaultTerms(), rates);
    expect(t.laborRates).toEqual({ perKwpPhp: 5000, fixedPhp: 10000, pctOfEquipment: 0 });
    expect(laborFor(14.76, t)).toBe(83800);
    expect(laborFor(2.46, t)).toBe(22300);
    expect(permitsFor(t, 500000)).toBe(15000);
    expect(laborBasis(t.laborRates!, 14.76, 0)).toBe('₱5,000/kWp × 14.76 kWp + ₱10,000');
    expect(priceSources(defaultTerms(), rates)).toEqual({ labor: 'company', permits: 'company' });
  });

  it('a price typed on the quote wins, and clearing the flag goes back to standard', () => {
    const typed = { ...defaultTerms(), laborPhp: 50000, laborManual: true, permitsPhp: 8000, permitsManual: true };
    const t = effectiveTerms(typed, rates);
    expect(t.laborRates).toBeUndefined();
    expect(t.permitRates).toBeUndefined();
    expect(laborFor(14.76, t)).toBe(50000);
    expect(permitsFor(t, 500000)).toBe(8000);
    expect(laborFor(14.76, effectiveTerms({ ...typed, laborManual: false }, rates))).toBe(83800);
  });

  it('without standard prices the app recommends labour 10% and permits 4% of equipment', () => {
    for (const r of [NO_RATES, null]) {
      const t = effectiveTerms(defaultTerms(), r);
      expect(priceSources(defaultTerms(), r)).toEqual({ labor: 'recommended', permits: 'recommended' });
      expect(laborFor(14.76, t, 550340)).toBe(55100);
      expect(permitsFor(t, 550340)).toBe(22100);
      expect(laborBasis(t.laborRates!, 14.76, 550340)).toBe('10% of equipment ₱550,340');
    }
  });

  it('percent-based company rates', () => {
    const r = { ...NO_RATES, laborPct: 0.12, permitsPhp: 10000, permitsPct: 0.01 };
    const t = effectiveTerms(defaultTerms(), r);
    expect(laborFor(10, t, 400000)).toBe(48000);
    expect(permitsFor(t, 400000)).toBe(14000);
  });

  it('reads and writes the database shape, ignoring bad values', () => {
    expect(ratesFromRow(ratesToRow(rates))).toEqual(rates);
    expect(ratesFromRow({ labor_per_kwp_php: -5, permits_php: 'x' })).toEqual(NO_RATES);
    expect(ratesFromRow(null)).toEqual(NO_RATES);
  });
});
