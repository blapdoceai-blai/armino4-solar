import { describe, expect, it } from 'vitest';
import { closedTotals, jobSummary, marginRow, marginText, unrecordedLines, type Baseline, type CostEntry, type MarginRow } from '../src/job-costing';

// Same numbers as supabase/tests/job_costing_test.sql (client "Signed online", quote Q-12).
const base: Baseline = {
  quoteId: 'q12',
  quoteNo: 'Q-12',
  option: 'Best',
  basis: 'signed',
  pricePhp: 950000,
  quoted: { equipmentPhp: 600000, markupPhp: 120000, laborPhp: 140000, permitsPhp: 40000, contingencyPhp: 50000 },
  lines: [
    { description: 'Panel', section: 'panels', qty: 24, unitPricePhp: 7000, supplier: 'S1' },
    { description: 'Inverter', section: 'inverter', qty: 1, unitPricePhp: 150000, supplier: 'S2' },
    { description: 'Mounting', section: 'mounting', qty: 1, unitPricePhp: null, supplier: null },
  ],
  baselineSetAt: '2026-12-02T00:00:00Z',
  closedOn: null,
  notes: null,
};
let n = 0;
const e = (x: Partial<CostEntry>): CostEntry => ({
  id: String(++n),
  kind: 'cost',
  category: 'materials',
  description: 'x',
  quoteLine: null,
  qty: null,
  amountPhp: 0,
  spentOn: '2026-12-02',
  paidTo: null,
  note: null,
  ...x,
});
const entries: CostEntry[] = [
  e({ description: 'Panels', quoteLine: 0, qty: 24, amountPhp: 160000 }),
  e({ description: 'Inverter', quoteLine: 1, amountPhp: 155000 }),
  e({ description: 'Mounting rails', quoteLine: 2, amountPhp: 30000 }),
  e({ description: 'Battery', amountPhp: 250000 }),
  e({ category: 'labour', amountPhp: 130000 }),
  e({ category: 'permits', amountPhp: 35000 }),
  e({ category: 'transport', amountPhp: 8000 }),
  e({ kind: 'charge', category: 'extra', amountPhp: 12000 }),
  e({ kind: 'charge', category: 'discount', amountPhp: 5000 }),
];

describe('job costing', () => {
  const s = jobSummary(base, entries);

  it('quoted cost is equipment at supplier cost + labour + permits; markup and contingency are the quoted margin', () => {
    expect(s.quotedCostPhp).toBe(780000);
    expect(s.quotedMarginPhp).toBe(170000);
    expect(s.quotedMarginPct).toBeCloseTo(170000 / 950000);
    expect(s.contingencyPhp).toBe(50000);
  });

  it('contract = signed price + extras − discounts; margin on the contract', () => {
    expect(s.contractPhp).toBe(957000);
    expect(s.actualCostPhp).toBe(768000);
    expect(s.actualMarginPhp).toBe(189000);
    expect(s.actualMarginPct).toBeCloseTo(189000 / 957000);
    expect(s.overPhp).toBe(-12000);
  });

  it('splits costs by category against the quote', () => {
    const by = Object.fromEntries(s.categories.map((c) => [c.id, c]));
    expect(by.materials).toMatchObject({ quotedPhp: 600000, actualPhp: 595000, overPhp: -5000 });
    expect(by.labour).toMatchObject({ quotedPhp: 140000, actualPhp: 130000, overPhp: -10000 });
    expect(by.permits).toMatchObject({ quotedPhp: 40000, actualPhp: 35000, overPhp: -5000 });
    expect(by.other).toMatchObject({ quotedPhp: 0, actualPhp: 8000, overPhp: 8000 });
  });

  it('compares each quoted materials line with what was bought for it', () => {
    expect(s.lines[0]).toMatchObject({ quotedPhp: 168000, actualPhp: 160000, overPhp: -8000, entries: 1 });
    expect(s.lines[1]).toMatchObject({ quotedPhp: 150000, actualPhp: 155000, overPhp: 5000 });
    expect(s.lines[2]).toMatchObject({ quotedPhp: null, actualPhp: 30000, overPhp: null });
    expect(s.otherMaterialsPhp).toBe(250000);
  });

  it('"record the rest as quoted" only offers priced lines with nothing bought yet', () => {
    expect(unrecordedLines(s)).toEqual([]);
    const fresh = jobSummary(base, []);
    expect(unrecordedLines(fresh).map((l) => l.index)).toEqual([0, 1]);
  });

  it('says how the job stands', () => {
    expect(marginText(s, false)).toBe('₱12,000 under the quoted cost so far; margin 19.7% (quoted 17.9%).');
    expect(marginText(jobSummary(base, []), false)).toBe('No costs recorded yet.');
    const over = jobSummary(base, [e({ category: 'labour', amountPhp: 800000 })]);
    expect(marginText(over, true)).toBe('₱20,000 over the quoted cost; margin 15.8% (quoted 17.9%).');
  });

  it('a signed option without a quote has no quoted costs', () => {
    const x = jobSummary({ ...base, quoted: null, lines: [] }, entries);
    expect(x.quotedCostPhp).toBeNull();
    expect(x.overPhp).toBeNull();
    expect(x.categories.every((c) => c.quotedPhp === null)).toBe(true);
    expect(marginText(x, false)).toMatch(/^No quoted costs to compare with; margin 19.7%\.$/);
  });

  it('adds up the Sales tab rows: only closed jobs count as final', () => {
    const row = (x: Partial<MarginRow>): MarginRow => ({
      clientId: 'c',
      name: 'n',
      option: 'Best',
      quoteNo: 'Q',
      pricePhp: 950000,
      extrasPhp: 12000,
      discountsPhp: 5000,
      quotedCostPhp: 780000,
      hasQuotedCosts: true,
      actualCostPhp: 768000,
      costEntries: 7,
      closedOn: '2026-12-02',
      ...x,
    });
    expect(marginRow(row({}))).toMatchObject({ contractPhp: 957000, quotedMarginPhp: 170000, actualMarginPhp: 189000, overPhp: -12000 });
    const t = closedTotals([row({}), row({ pricePhp: 400000, extrasPhp: 0, discountsPhp: 0, quotedCostPhp: 320000, actualCostPhp: 350000 }), row({ closedOn: null })]);
    expect(t.jobs).toBe(2);
    expect(t.contractPhp).toBe(1357000);
    expect(t.costPhp).toBe(1118000);
    expect(t.marginPct).toBeCloseTo(239000 / 1357000);
    expect(t.quotedMarginPct).toBeCloseTo(250000 / 1350000);
    expect(t.overBudget).toBe(1);
  });
});
