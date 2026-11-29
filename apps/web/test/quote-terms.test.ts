import { describe, expect, it } from 'vitest';
import { effectiveTerms, laborBasis, laborFor, NO_RATES, ratesFromRow, ratesToRow } from '../src/quote-terms';
import { defaultTerms } from '../src/state';

const rates = { laborPerKwpPhp: 5000, laborFixedPhp: 10000, permitsPhp: 15000, updatedOn: '2026-11-29' };

describe('standard quote prices', () => {
  it('prefills labour by each option size and permits from the company rates', () => {
    const t = effectiveTerms(defaultTerms(), rates);
    expect(t.laborRates).toEqual({ perKwpPhp: 5000, fixedPhp: 10000 });
    expect(laborFor(14.76, t)).toBe(83800);
    expect(laborFor(2.46, t)).toBe(22300);
    expect(t.permitsPhp).toBe(15000);
    expect(laborBasis(rates, 14.76)).toBe('₱5,000/kWp × 14.76 kWp + ₱10,000 = ₱83,800');
  });

  it('a price typed on the quote wins, and clearing the flag goes back to standard', () => {
    const typed = { ...defaultTerms(), laborPhp: 50000, laborManual: true, permitsPhp: 8000, permitsManual: true };
    const t = effectiveTerms(typed, rates);
    expect(t.laborRates).toBeUndefined();
    expect(laborFor(14.76, t)).toBe(50000);
    expect(t.permitsPhp).toBe(8000);
    expect(laborFor(14.76, effectiveTerms({ ...typed, laborManual: false }, rates))).toBe(83800);
  });

  it('without standard rates the typed value is used as before', () => {
    const t = effectiveTerms({ ...defaultTerms(), laborPhp: 40000 }, NO_RATES);
    expect(t.laborRates).toBeUndefined();
    expect(laborFor(10, t)).toBe(40000);
    expect(effectiveTerms({ ...defaultTerms(), laborPhp: 40000 }, null).laborPhp).toBe(40000);
  });

  it('reads and writes the database shape, ignoring bad values', () => {
    expect(ratesFromRow(ratesToRow(rates))).toEqual(rates);
    expect(ratesFromRow({ labor_per_kwp_php: -5, permits_php: 'x' })).toEqual(NO_RATES);
    expect(ratesFromRow(null)).toEqual(NO_RATES);
  });
});
