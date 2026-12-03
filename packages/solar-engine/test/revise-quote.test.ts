import { describe, expect, it } from 'vitest';
import { DEFAULT_PRICING, clientPricing, parsePricingTerms, turnkeyPricing, type PricingTerms } from '../src/pricing.js';

// 3 Dec 2026: a client finds the proposal too high and asks to drop net metering and VAT.
const ref = (over: Partial<PricingTerms> = {}) =>
  turnkeyPricing({ materialsPhp: 677_940, inverterPhp: 120_000, batteryPhp: 180_000, kWp: 17.22, batteryKwh: 16.07, terms: { ...DEFAULT_PRICING, ...over } });
const sum = (xs: { amountPhp: number }[]) => Math.round(xs.reduce((s, x) => s + x.amountPhp, 0) * 100);

describe('drop net metering (zero export)', () => {
  const base = ref();
  const zero = ref({ netMetering: false });

  it('removes only the Meralco processing; PEE plans and the LGU permit stay', () => {
    expect(zero.costLines.some((l) => l.key === 'meralcoNm')).toBe(false);
    expect(zero.costLines.some((l) => l.key === 'peePlans')).toBe(true);
    expect(zero.costLines.some((l) => l.key === 'lguPermit')).toBe(true);
    // ₱10,000 + 5% contingency, then overhead, margin and VAT
    expect(base.sellingPricePhp - zero.sellingPricePhp).toBeCloseTo(10_000 * 1.05 * 1.1 / 0.8 * 1.12, 0);
    expect(zero.netMetering).toBe(false);
  });

  it('shows "Permits & PEE plans" instead of "Net metering" and still adds up', () => {
    const keys = zero.categories.map((c) => c.key);
    expect(keys).toContain('permits');
    expect(keys).not.toContain('netMetering');
    expect(sum(zero.categories)).toBe(Math.round(zero.sellingPricePhp * 100));
  });

  it('has three payments (no "net metering approved" payment) that total the price', () => {
    expect(zero.milestones.map((m) => m.key)).toEqual(['signing', 'pre_install', 'energized']);
    expect(zero.netMeteringAmountPhp).toBe(0);
    expect(sum(zero.milestones)).toBe(Math.round(zero.sellingPricePhp * 100));
    expect(zero.milestones[1]!.basis).not.toMatch(/net metering/);
  });

  it('absent netMetering keeps the older quotes exactly as they were', () => {
    expect(ref({ netMetering: true }).sellingPricePhp).toBe(base.sellingPricePhp);
    expect(base.milestones).toHaveLength(4);
  });
});

describe('VAT-registered vs non-VAT', () => {
  const vat = ref();
  const nonVat = ref({ taxMode: 'non-vat' });

  it('non-VAT: no VAT line, 3% percentage tax built in, same profit', () => {
    expect(nonVat.vatPhp).toBe(0);
    expect(nonVat.categories.some((c) => c.key === 'vat')).toBe(false);
    expect(nonVat.percentageTaxPhp).toBeCloseTo(nonVat.sellingPricePhp * 0.03, 1);
    expect(nonVat.profitPhp).toBeCloseTo(nonVat.priceBeforeVatPhp * 0.2, 1);
    expect(sum(nonVat.categories)).toBe(Math.round(nonVat.sellingPricePhp * 100));
    // cheaper to the client than 12% VAT, dearer than simply deleting the VAT line
    expect(nonVat.sellingPricePhp).toBeLessThan(vat.sellingPricePhp);
    expect(nonVat.sellingPricePhp).toBeGreaterThan(vat.priceBeforeVatPhp);
  });

  it('0% percentage tax (8% income-tax option) prices like no tax at all', () => {
    const p = ref({ taxMode: 'non-vat', percentageTaxPct: 0 });
    expect(p.sellingPricePhp).toBeCloseTo(vat.priceBeforeVatPhp, 1);
  });

  it('tells the client which it is', () => {
    expect(clientPricing(nonVat, { ...DEFAULT_PRICING, taxMode: 'non-vat' }).taxNote).toMatch(/not VAT-registered/);
    expect(clientPricing(vat, DEFAULT_PRICING).taxNote).toMatch(/12% VAT/);
  });

  it('companies without taxMode keep the old behaviour (VAT 0 shows the "not VAT-registered" line)', () => {
    const { taxMode: _t, ...legacy } = DEFAULT_PRICING;
    const p = turnkeyPricing({ materialsPhp: 677_940, inverterPhp: 120_000, batteryPhp: 180_000, kWp: 17.22, batteryKwh: 16.07, terms: { ...legacy, vatPct: 0 } });
    expect(p.percentageTaxPhp).toBe(0);
    expect(p.categories.find((c) => c.key === 'vat')?.label).toBe('VAT (not VAT-registered)');
  });
});

describe('special discount (the legal way to lower a VAT-registered price)', () => {
  const base = ref();
  const d = ref({ discountPhp: 50_000 });

  it('comes off before VAT, so VAT is charged on the lower price', () => {
    expect(d.priceBeforeVatPhp).toBeCloseTo(base.priceBeforeVatPhp - 50_000, 1);
    expect(d.vatPhp).toBeCloseTo(d.priceBeforeVatPhp * 0.12, 1);
    expect(base.sellingPricePhp - d.sellingPricePhp).toBeCloseTo(56_000, 0);
  });

  it('shows as its own negative line and comes out of profit, with a warning', () => {
    const line = d.categories.find((c) => c.key === 'discount');
    expect(line?.amountPhp).toBe(-50_000);
    expect(sum(d.categories)).toBe(Math.round(d.sellingPricePhp * 100));
    expect(base.profitPhp - d.profitPhp).toBeCloseTo(50_000, 1);
    expect(d.profit.warnings.join(' ')).toMatch(/comes out of your profit/);
    expect(sum(d.milestones)).toBe(Math.round(d.sellingPricePhp * 100));
  });

  it('warns when the discount is bigger than the profit', () => {
    expect(ref({ discountPhp: 400_000 }).profit.warnings.join(' ')).toMatch(/loses/);
  });
});

describe('parsePricingTerms', () => {
  it('reads netMetering, discount and tax mode', () => {
    const p = parsePricingTerms({ netMetering: false, discountPhp: 20_000, taxMode: 'non-vat', percentageTaxPct: 0.03 }) as PricingTerms;
    expect(p.netMetering).toBe(false);
    expect(p.discountPhp).toBe(20_000);
    expect(p.taxMode).toBe('non-vat');
    expect(parsePricingTerms({ taxMode: 'none' })).toMatch(/taxMode/);
  });
});

describe('company pricing saved before the tax setting', () => {
  it('VAT 0 without taxMode stays legacy; VAT 12% reads as VAT-registered', () => {
    expect((parsePricingTerms({ vatPct: 0 }) as PricingTerms).taxMode).toBeUndefined();
    expect((parsePricingTerms({ vatPct: 0.12 }) as PricingTerms).taxMode).toBe('vat');
  });
});
