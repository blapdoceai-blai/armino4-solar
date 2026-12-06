import { describe, expect, it } from 'vitest';
import { buildQuoteDocument, repeatedOptions, catalog, computeProject, DEFAULT_TERMS, optionLaborPhp, optionTotals, RECOMMENDED_LABOR, RECOMMENDED_PERMITS, standardPermitsPhp, quoteOptionFromProject, standardLaborPhp, type QuoteDocInput } from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const result = computeProject(REV_B_INPUT);
const options = result.options.map((po) =>
  quoteOptionFromProject(po, { designId: `d-${po.option.label}`, panel: catalog.TCL_615, batteryName: catalog.TIANNENG_16.model }),
);
const input = (over: Partial<QuoteDocInput> = {}): QuoteDocInput => ({
  company: { name: 'Test Installer', address: 'Quezon City', contact: '0917 000 0000' },
  client: { name: 'Reference residence', address: null },
  monthlyUseKwh: result.consumption.monthlyKwh,
  monthlyBillPhp: result.consumption.monthlyPhp,
  assumptions: { ratePhpPerKwh: 16.82, rateDate: '2026-11', peakSunHours: 4.5, derating: 0.8, nightShare: 0.4 },
  options,
  selected: 'Better',
  terms: { ...DEFAULT_TERMS, markupPct: 0.2, laborPhp: 60000, permitsPhp: 15000, contingencyPct: 0.05, issuedOn: '2026-11-29' },
  quoteNo: 'Q-2026-0001',
  ...over,
});

describe('buildQuoteDocument', () => {
  it('prices the selected option from its purchasing list with markup, labour, permits and contingency', () => {
    const doc = buildQuoteDocument(input());
    const equipment = result.options[1]!.bom.totalPhp;
    const subtotal = equipment * 1.2 + 60000 + 15000;
    expect(doc.totals.totalPhp).toBeCloseTo(subtotal * 1.05, 1);
    expect(doc.validUntil).toBe('2026-12-14');
    // client-facing breakdown folds the markup into equipment and adds up to the total
    expect(doc.price[0]!.amountPhp).toBeCloseTo(equipment * 1.2, 1);
    expect(doc.price.reduce((s, p) => s + p.amountPhp, 0)).toBeCloseTo(doc.totals.totalPhp, 1);
  });

  it('is a draft while a red check has no engineer override', () => {
    const doc = buildQuoteDocument(input());
    expect(doc.draft).toBe(true);
    expect(doc.draftReasons[0]).toMatch(/compatibility list/);
    expect(doc.summary.every((s) => s.blocked)).toBe(true);

    const overridden = result.options.map((po) =>
      quoteOptionFromProject(po, {
        designId: 'x',
        panel: catalog.TCL_615,
        batteryName: catalog.TIANNENG_16.model,
        overrides: { [`${po.option.label}:BATTERY_COMPAT`]: { by: 'Engr. Test, PRC 0000', reason: 'GoodWe PH confirmed in writing', at: '2026-11-29T01:00:00Z' } },
      }),
    );
    const ok = buildQuoteDocument(input({ options: overridden }));
    expect(ok.draft).toBe(false);
    expect(ok.overrides).toEqual([expect.objectContaining({ by: 'Engr. Test, PRC 0000', at: '2026-11-29' })]);
  });

  it('shows all three options with the same terms, and the system, savings, warranties and disclaimers', () => {
    const doc = buildQuoteDocument(input());
    expect(doc.summary.map((s) => s.label)).toEqual(['Good', 'Better', 'Best']);
    expect(doc.summary[1]!.system).toBe('24 × TCL TCL-MI615-DT210RP-66NS 615 W = 14.76 kWp');
    expect(doc.summary[2]!.totalPhp).toBeGreaterThan(doc.summary[1]!.totalPhp);
    expect(doc.summary[1]!.paybackYears).toBeCloseTo(doc.totals.totalPhp / (options[1]!.monthlySavingPhp * 12), 1);
    expect(doc.equipment[0]).toEqual({ section: 'Solar panels', items: [{ description: expect.stringContaining('TCL'), qty: 24 }] });
    expect(doc.warranties.find((w) => w.label === 'Workmanship')!.value).toBe('To be confirmed by the installer');
    expect(doc.disclaimers.join(' ')).toMatch(/licensed PEE/);
    expect(doc.assumptions[0]).toMatch(/₱16\.82\/kWh \(2026-11\)/);
    // the price snapshot keeps supplier unit prices and dates for the installer
    expect(doc.snapshot.lines.find((l) => l.section === 'panels')).toMatchObject({ unitPricePhp: 6500, priceDate: '2026-11-28' });
  });

  it('leaves out an option that repeats another (same equipment and price), never the quoted one', () => {
    expect(buildQuoteDocument(input()).sameAs).toEqual([]);
    // Roof full: Best ends up the same system as Better.
    const best = { ...options[1]!, label: 'Best' as const, designId: 'd-Best' };
    const same = [options[0]!, options[1]!, best];
    const doc = buildQuoteDocument(input({ options: same }));
    expect(doc.summary.map((s) => s.label)).toEqual(['Good', 'Better']);
    expect(doc.sameAs).toEqual([{ label: 'Best', sameAs: 'Better' }]);
    // Quoting Best itself keeps Best and drops Better instead.
    const docBest = buildQuoteDocument(input({ options: same, selected: 'Best' }));
    expect(docBest.summary.map((s) => s.label)).toEqual(['Good', 'Best']);
    expect(docBest.sameAs).toEqual([{ label: 'Better', sameAs: 'Best' }]);
    expect(repeatedOptions([{ label: 'Good' }, { label: 'Better' }, { label: 'Best' }], () => 'x')).toEqual([
      { label: 'Better', sameAs: 'Good' },
      { label: 'Best', sameAs: 'Good' },
    ]);
  });

  it('optionTotals matches quoteTotals on the purchasing list', () => {
    const t = optionTotals(options[0]!, input().terms);
    expect(t.equipmentPhp).toBeCloseTo(result.options[0]!.bom.totalPhp, 2);
  });

  it('standard labour follows each option\'s kWp, rounded up to ₱100, and a typed price wins when no rates are set', () => {
    expect(standardLaborPhp({ perKwpPhp: 5000, fixedPhp: 10000 }, 14.76)).toBe(83800);
    expect(standardLaborPhp({ perKwpPhp: 0, fixedPhp: 0 }, 10)).toBe(0);
    const rates = { perKwpPhp: 5000, fixedPhp: 10000 };
    const doc = buildQuoteDocument(input({ terms: { ...input().terms, laborPhp: 1, laborRates: rates } }));
    for (const s of doc.summary) {
      const o = options.find((x) => x.label === s.label)!;
      const t = optionTotals(o, { ...input().terms, laborRates: rates });
      expect(t.laborPhp).toBe(standardLaborPhp(rates, o.kWp));
      expect(s.totalPhp).toBeCloseTo(t.totalPhp, 2);
    }
    expect(doc.snapshot.terms.laborRates).toEqual(rates);
    expect(optionLaborPhp(options[0]!, { laborPhp: 42000 })).toBe(42000);
  });

  it('labour and permits as a percent of each option\'s equipment cost (the app recommendation)', () => {
    const terms = { ...input().terms, laborRates: RECOMMENDED_LABOR, permitRates: RECOMMENDED_PERMITS };
    for (const o of options) {
      const t = optionTotals(o, terms);
      expect(t.laborPhp).toBe(Math.ceil((0.1 * t.equipmentPhp) / 100) * 100);
      expect(t.permitsPhp).toBe(Math.ceil((0.04 * t.equipmentPhp) / 100) * 100);
    }
    expect(standardPermitsPhp({ fixedPhp: 15000 }, 500000)).toBe(15000);
    expect(standardLaborPhp({ perKwpPhp: 1000, fixedPhp: 5000, pctOfEquipment: 0.05 }, 10, 200000)).toBe(25000);
  });
});

import { priceDateLine } from '../src/index.js';

describe('price date line (6 Dec 2026)', () => {
  it('one date: as of that date', () => {
    expect(priceDateLine([{ description: 'Panel', priceDate: '2026-11-30' }], '2026-12-06')).toBe('Equipment prices as of 2026-11-30.');
  });
  it('several dates: the oldest first, and items older than 60 days named', () => {
    const t = priceDateLine(
      [
        { description: 'Panel', priceDate: '2026-11-30' },
        { description: 'Battery breaker', priceDate: '2026-09-23' },
        { description: 'Cable', priceDate: null },
      ],
      '2026-12-06',
    );
    expect(t).toBe('Equipment prices as of 2026-09-23 (oldest) to 2026-11-30. Prices older than 60 days, to be confirmed with the supplier before ordering: Battery breaker (2026-09-23).');
  });
  it('no dates: the issue date', () => {
    expect(priceDateLine([], '2026-12-06')).toBe('Equipment prices as of 2026-12-06.');
  });
});
