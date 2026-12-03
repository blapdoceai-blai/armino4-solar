import { describe, expect, it } from 'vitest';
import { DEFAULT_PRICING, clientPricing, parsePricingTerms, turnkeyPricing, type PricingTerms } from '../src/pricing.js';

// Doc 07 reference check (Purchase_List_Recommended_Deye_Dyness_TCL.xlsx, "Pricing (turnkey)"):
// 17.22 kWp, materials ₱677,940 → total cost ≈ ₱1,000,035 → selling ≈ ₱1,540,053 incl. VAT;
// payments ₱30,000 / ₱693,827 / ₱770,027 / ₱46,200; cash flow covered.
const ref = (over: Partial<PricingTerms> = {}, inverterPhp = 120_000, batteryPhp = 180_000) =>
  turnkeyPricing({ materialsPhp: 677_940, inverterPhp, batteryPhp, kWp: 17.22, batteryKwh: 16.07, terms: { ...DEFAULT_PRICING, ...over } });

describe('doc 07 turnkey pricing', () => {
  const p = ref();

  it('reproduces total cost and selling price within ₱1', () => {
    expect(Math.abs(p.totalCostPhp - 1_000_035)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.sellingPricePhp - 1_540_053)).toBeLessThanOrEqual(1);
    expect(p.priceBeforeVatPhp).toBeCloseTo(p.totalCostPhp * 1.1 / 0.8, 1);
    expect(p.vatPhp).toBeCloseTo(p.priceBeforeVatPhp * 0.12, 1);
  });

  it('reproduces the four payment milestones within ₱1 and they total the selling price', () => {
    const amounts = p.milestones.map((m) => m.amountPhp);
    [30_000, 693_827, 770_027, 46_200].forEach((x, k) => expect(Math.abs(amounts[k]! - x)).toBeLessThanOrEqual(1));
    expect(amounts.reduce((s, x) => s + x, 0)).toBeCloseTo(p.sellingPricePhp, 2);
    expect(p.netMeteringAmountPhp).toBeCloseTo(92_400, 0);
    expect(p.cashFlow.ok).toBe(true);
    expect(p.cashFlow.message).toBeNull();
  });

  it('client categories add up exactly to the selling price', () => {
    const sum = p.categories.reduce((s, c) => s + c.amountPhp, 0);
    expect(Math.round(sum * 100)).toBe(Math.round(p.sellingPricePhp * 100));
    expect(p.categories.map((c) => c.key)).toEqual(['inverter', 'battery', 'netMetering', 'mobilization', 'solarInstallation', 'vat']);
    // each category = its cost × (price before VAT ÷ total cost)
    expect(p.categories[0]!.amountPhp).toBeCloseTo(120_000 * p.factor, 1);
    expect(p.categories[2]!.amountPhp).toBeCloseTo(60_000 * p.factor, 1);
  });

  it('client output carries no cost, overhead or margin', () => {
    const c = clientPricing(p, DEFAULT_PRICING, '2 years on installation');
    const text = JSON.stringify(c).toLowerCase();
    for (const word of ['overhead', 'margin', 'profit', 'cost', 'contingency', 'factor']) expect(text).not.toContain(word);
    expect(c.included.map((i) => i.value)).toContain('FREE');
    expect(c.included.find((i) => i.label === 'Workmanship warranty')?.value).toBe('Included (2 years on installation)');
  });

  it('cash-flow check warns when payments 1 + 2 do not cover materials', () => {
    const q = ref({ preInstallPct: 0.2 });
    expect(q.cashFlow.ok).toBe(false);
    expect(q.cashFlow.message).toMatch(/^Short by ₱[\d,]+ — raise deposit or payment 2 %$/);
    expect(q.profit.warnings.some((w) => w.startsWith('Short by'))).toBe(true);
  });

  it('VAT 0 when not VAT-registered; payments still total the price', () => {
    const q = ref({ vatPct: 0 });
    expect(q.vatPhp).toBe(0);
    expect(q.milestones.reduce((s, m) => s + m.amountPhp, 0)).toBeCloseTo(q.sellingPricePhp, 2);
    expect(q.categories.reduce((s, c) => s + c.amountPhp, 0)).toBeCloseTo(q.sellingPricePhp, 2);
  });

  it('mobilization tiers and maintenance plan', () => {
    expect(ref({ mobilizationTier: 'T4' }).costLines.find((l) => l.key === 'mobilization')!.amountPhp).toBe(80_000);
    expect(p.maintenance.annualFeePhp).toBeCloseTo(p.sellingPricePhp * 0.015, 2);
    expect(p.maintenance.text).toMatch(/^Year 1: FREE\. From year 2: ₱23,101 per year/);
  });

  it('profit panel: margin minimum and ₱/kWp range warnings', () => {
    const q = ref({ minMarginPct: 0.25, pricePerKwpMaxPhp: 80_000 });
    expect(q.profit.netProfitPct).toBeCloseTo(0.2, 6);
    expect(q.profit.kwpRange).toBe('above');
    expect(q.profit.warnings.length).toBe(2);
    expect(q.profit.pricePerKwpPhp).toBeCloseTo(p.sellingPricePhp / 17.22, 1);
  });

  it('optional installation guarantee', () => {
    expect(p.guarantee).toBeNull();
    const q = ref({ guarantee: { enabled: true, days: 30, refundPctPerDay: 0.001 } });
    expect(q.guarantee?.refundPerDayPhp).toBeCloseTo(q.sellingPricePhp * 0.001, 2);
  });

  it('parsePricingTerms keeps defaults and rejects bad values', () => {
    expect(parsePricingTerms(undefined)).toEqual(DEFAULT_PRICING);
    const t = parsePricingTerms({ marginPct: 0.25, mobilizationTier: 'T2', mobilizationPhp: { T2: 35000 } }) as PricingTerms;
    expect(t.marginPct).toBe(0.25);
    expect(t.mobilizationPhp).toEqual({ T1: 15000, T2: 35000, T3: 50000, T4: 80000 });
    expect(parsePricingTerms({ marginPct: 20 })).toMatch(/marginPct/);
    expect(parsePricingTerms({ mobilizationTier: 'T9' })).toMatch(/mobilizationTier/);
  });
});
