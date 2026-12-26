import { describe, expect, it } from 'vitest';
import { offers } from '@armino4/solar-engine';
import { compute } from './compute';
import { billDrift, billSizing } from './cloud/bills';
import { equipment, priceOf } from './equipment';
import { BATTERIES, INVERTERS, OFFERS, PANELS, referenceProject, removeRetired, setOffers } from './state';
import { EXAMPLE_PRICE, SAMPLE_BATTERIES, SAMPLE_INVERTERS, SAMPLE_PANELS, sampleBills, sampleProject } from './sample-data';
import { autoOpenSample, nextTour, SAMPLE_TOUR } from './sample-tour';

const design = () => compute(sampleProject());

describe('the ready-made sample client', () => {
  it('found every model it names', () => {
    expect([SAMPLE_PANELS.length, SAMPLE_INVERTERS.length, SAMPLE_BATTERIES.length]).toEqual([3, 3, 2]);
  });

  it('is a finished design: sized options, no red checks, every line priced', () => {
    const c = design();
    expect(c.error).toBeUndefined();
    expect(c.preliminary).toBe(false);
    expect(c.options.map((o) => o.option.label)).toEqual(expect.arrayContaining(['Good', 'Better', 'Best']));
    for (const o of c.options) {
      expect(o.checks.filter((x) => x.status === 'fail')).toEqual([]);
      expect(o.bom.lines.filter((l) => l.unitPricePhp == null).map((l) => l.itemId)).toEqual([]);
      expect(o.savings.paybackYears).toBeGreaterThan(1);
    }
  });

  it('shows only example prices, never a supplier’s', () => {
    setOffers([...offers.OFFERS]);
    const c = design();
    expect(new Set(OFFERS.map((o) => o.supplier))).toEqual(new Set([EXAMPLE_PRICE]));
    for (const o of c.options) for (const l of o.bom.lines) expect(l.supplier).toBe(EXAMPLE_PRICE);
  });

  it('gives a real client its own equipment and prices back', () => {
    setOffers([...offers.OFFERS]);
    const real = referenceProject();
    equipment(real);
    const before = { counts: [PANELS.length, INVERTERS.length, BATTERIES.length], offers: OFFERS.length, ja: priceOf('ja-630') };
    design();
    expect(PANELS.length).toBe(3);
    equipment(real);
    expect({ counts: [PANELS.length, INVERTERS.length, BATTERIES.length], offers: OFFERS.length, ja: priceOf('ja-630') }).toEqual(before);
  });

  it('keeps real prices and hidden products that load while it is open, and stays complete itself', () => {
    setOffers([]);
    design();
    removeRetired(['ja-630']);
    setOffers([...offers.OFFERS]);
    expect(design().options.length).toBeGreaterThan(2);
    equipment(referenceProject());
    expect(OFFERS.length).toBe(offers.OFFERS.length);
    expect(PANELS.some((x) => x.id === 'ja-630')).toBe(false);
  });

  it('is sized from its own bills, so no "bills changed" warning shows', () => {
    const p = sampleProject();
    const b = billSizing(sampleBills(), p.assumptions.ratePhpPerKwh);
    expect(b?.avg.months).toBe(3);
    expect(billDrift(p, b)).toEqual({ kwh: false, rate: false });
  });

  it('dates the bills to the last three months, across a new year too', () => {
    expect(sampleBills(new Date(2027, 0, 15)).map((b) => b.period)).toEqual(['2026-12-01', '2026-11-01', '2026-10-01']);
  });

  it('opens by itself once, only for an owner with no clients', () => {
    expect(autoOpenSample(true, { clients: 0 }, false)).toBe(true);
    expect(autoOpenSample(true, { clients: 0 }, true)).toBe(false);
    expect(autoOpenSample(true, { clients: 2 }, false)).toBe(false);
    expect(autoOpenSample(false, { clients: 0 }, false)).toBe(false);
  });

  it('tours every page once, then ends', () => {
    expect(nextTour('sizing')?.tab).toBe('checks');
    expect(nextTour(SAMPLE_TOUR[SAMPLE_TOUR.length - 1]!.tab)).toBeNull();
    expect(nextTour('clients')).toBeNull();
  });
});
