import { describe, expect, it } from 'vitest';
import { DEFAULT_PRICING } from '@armino4/solar-engine';
import { effectiveTerms, pricingFromRow, pricingToRow } from '../src/quote-terms';
import { defaultTerms } from '../src/state';

describe('turnkey quote terms (doc 07)', () => {
  it('quotes use the company pricing unless the older markup method is chosen', () => {
    const company = { ...DEFAULT_PRICING, marginPct: 0.25 };
    expect(effectiveTerms(defaultTerms(), null, company).pricing).toEqual(company);
    expect(effectiveTerms({ ...defaultTerms(), markupMethod: true }, null, company).pricing).toBeUndefined();
    const own = { ...company, mobilizationTier: 'T3' as const };
    expect(effectiveTerms({ ...defaultTerms(), pricing: own }, null, company).pricing).toEqual(own);
  });

  it('pricing_defaults round-trips; empty or broken rows give the placeholders', () => {
    expect(pricingFromRow({})).toEqual({ pricing: DEFAULT_PRICING, updatedOn: null, set: false });
    expect(pricingFromRow({ marginPct: 7 }).pricing).toEqual(DEFAULT_PRICING);
    const row = pricingToRow({ ...DEFAULT_PRICING, marginPct: 0.22, mobilizationTier: 'T4', structuresPhp: 50000 }, '2026-12-03');
    const back = pricingFromRow(row);
    expect(back.pricing.marginPct).toBe(0.22);
    expect(back.pricing.mobilizationTier).toBe('T1'); // per-quote fields are not company defaults
    expect(back.pricing.structuresPhp).toBe(0);
    expect(back.updatedOn).toBe('2026-12-03');
    expect(back.set).toBe(true);
  });
});
