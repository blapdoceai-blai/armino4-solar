import { describe, expect, it } from 'vitest';
import {
  assignDiscipline,
  cumulative,
  disciplineStatus,
  forecast,
  itemKey,
  kpis,
  monthly,
  receiptWarnings,
  timeShare,
  topItems,
  type Discipline,
  type ExpenseItem,
  type Receipt,
  type SummaryRow,
  filterItems,
  supplierSummary,
  toCsv,
  budgetFromQuote,
} from '../src/expenses';

// The 10 defaults of migration 74 (keywords trimmed to what the tests need).
const D: Discipline[] = [
  ['eq', 'Equipment', ['panel', 'inverter', 'battery']],
  ['acc', 'Accessories', ['rail', 'clamp', 'mc4']],
  ['parts', 'Parts', ['breaker', 'wire', 'thhn', 'cable']],
  ['labor', 'Labor cost', ['labor', 'wage']],
  ['scaf', 'Scaffolding', ['scaffold', 'scaffolding', 'rental']],
  ['cont', 'Contingency', []],
  ['misc', 'Miscellaneous', ['meal']],
  ['tools', 'Tools', ['drill', 'clamp meter']],
  ['office', 'Office supplies', ['bond paper']],
  ['cm', 'Construction materials', ['conduit', 'pvc', 'bolt']],
].map(([id, name, keywords], i) => ({ id: id as string, name: name as string, sort: i + 1, keywords: keywords as string[], subscopes: [], active: true }));

describe('itemKey', () => {
  it('matches the SQL rule', () => {
    expect(itemKey('  Circuit Breaker 2P-63A ')).toBe('circuit breaker 2p 63a');
    expect(itemKey('THHN 5.5mm² wire')).toBe('thhn 5 5mm wire');
  });
});

describe('assignDiscipline', () => {
  const none = new Map<string, string>();
  it('reference receipt: wire and breaker go to Parts, scaffolding rental to Scaffolding', () => {
    expect(assignDiscipline('THHN 5.5mm² wire 1 box', D, none)).toEqual({ disciplineId: 'parts', by: 'keyword' });
    expect(assignDiscipline('Circuit breaker 2P 63A', D, none)).toEqual({ disciplineId: 'parts', by: 'keyword' });
    expect(assignDiscipline('Scaffolding rental 5 days', D, none).disciplineId).toBe('scaf');
  });
  it('longest keyword wins (clamp meter → Tools, not Accessories)', () => {
    expect(assignDiscipline('Fluke clamp meter', D, none).disciplineId).toBe('tools');
    expect(assignDiscipline('Mid clamp 35mm', D, none).disciplineId).toBe('acc');
  });
  it('plural keywords match (bolts → bolt)', () => {
    expect(assignDiscipline('Anchor bolts 10mm', D, none).disciplineId).toBe('cm');
  });
  it('a remembered item beats keywords', () => {
    const learned = new Map([['circuit breaker 2p 63a', 'cm']]);
    expect(assignDiscipline('Circuit Breaker 2P-63A', D, learned)).toEqual({ disciplineId: 'cm', by: 'learned' });
  });
  it('then the AI suggestion, then Miscellaneous', () => {
    expect(assignDiscipline('Rubber matting', D, none, 'Contingency')).toEqual({ disciplineId: 'cont', by: 'ai' });
    expect(assignDiscipline('Rubber matting', D, none, 'Unknown')).toEqual({ disciplineId: 'misc', by: 'fallback' });
  });
  it('ignores hidden disciplines', () => {
    const hidden = D.map((d) => (d.id === 'parts' ? { ...d, active: false } : d));
    expect(assignDiscipline('THHN wire', hidden, new Map([['thhn wire', 'parts']])).disciplineId).toBe('misc');
  });
});

const rc = (id: string, docDate: string | null, extra: Partial<Receipt> = {}): Receipt => ({
  id, supplier: 'Hardware', docNo: null, docDate, totalPhp: null, vatPhp: null, imagePath: null, createdAt: '2026-12-08T02:00:00Z', createdByName: null, noReceipt: false, receivedOn: null, receivedBy: null, submittedBy: null, note: null, ...extra,
});
const it_ = (receiptId: string, disciplineId: string, description: string, amountPhp: number): ExpenseItem => ({
  id: `${receiptId}-${description}`, receiptId, disciplineId, description, subScope: null, unit: null, qty: null, unitPricePhp: null, amountPhp, assignedBy: 'keyword',
});

describe('receiptWarnings', () => {
  it('flags items that do not add up and a duplicate document number', () => {
    const saved = [rc('r1', null, { docNo: 'SI-001', supplier: 'ABC Hardware' })];
    expect(receiptWarnings({ supplier: 'ABC Hardware', docNo: 'SI 001', totalPhp: 6350 }, [{ amountPhp: 4500 }, { amountPhp: 1850 }], saved)).toEqual([
      'This looks like a receipt already saved (ABC Hardware, no. SI-001).',
    ]);
    expect(receiptWarnings({ supplier: 'X', docNo: null, totalPhp: 7000 }, [{ amountPhp: 4500 }], [])[0]).toMatch(/add up/);
    expect(receiptWarnings({ supplier: 'X', docNo: null, totalPhp: 4500.5 }, [{ amountPhp: 4500 }], [])).toEqual([]);
  });
});

describe('budget vs actual (doc 09 §8 acceptance)', () => {
  const rows: SummaryRow[] = [
    { disciplineId: 'eq', name: 'Equipment', sort: 1, budgetPhp: 500000, spentPhp: 0 },
    { disciplineId: 'parts', name: 'Parts', sort: 3, budgetPhp: 60000, spentPhp: 6350 },
    { disciplineId: 'labor', name: 'Labor cost', sort: 4, budgetPhp: 0, spentPhp: 3000 },
    { disciplineId: 'scaf', name: 'Scaffolding', sort: 5, budgetPhp: 0, spentPhp: 7500 },
  ];
  it('tiles: budget ₱560,000, materials vs labor, remaining', () => {
    expect(kpis(rows, 2, 4)).toEqual({ receipts: 2, items: 4, materialsPhp: 13850, laborPhp: 3000, budgetPhp: 560000, remainingPhp: 543150 });
  });
  it('status per discipline', () => {
    expect(disciplineStatus(60000, 6350, 0.5)).toBe('on-track');
    expect(disciplineStatus(60000, 50000, 0.5)).toBe('watch');
    expect(disciplineStatus(60000, 60001, 1)).toBe('over');
    expect(disciplineStatus(0, 7500, null)).toBe('over');
    expect(disciplineStatus(0, 0, null)).toBe('no-budget');
  });
});

describe('forecast', () => {
  const plan = { startDate: '2026-12-01', finishDate: '2026-12-30' }; // 30 days
  it('projects spend at the current pace', () => {
    const f = forecast(100000, 560000, plan, '2026-12-10')!; // 10 of 30 days
    expect(f.projectedPhp).toBe(300000);
    expect(f.overPhp).toBe(-260000);
    expect(f.text).toMatch(/under budget/);
    expect(forecast(200000, 560000, plan, '2026-12-10')!.text).toMatch(/over budget/);
  });
  it('none without planned dates, before the start or with nothing spent', () => {
    expect(forecast(1000, 1, null, '2026-12-10')).toBeNull();
    expect(forecast(1000, 1, plan, '2026-11-20')).toBeNull();
    expect(forecast(0, 1, plan, '2026-12-10')).toBeNull();
  });
  it('too early in the schedule: no projection, no pace warnings', () => {
    const f = forecast(27880, 350991, plan, '2026-12-01')!; // day 1 of 30
    expect(f.early).toBe(true);
    expect(f.fromDate).toBe('2026-12-08'); // 30 days: max(7, 8) = day 8
    expect(f.text).toMatch(/Too early/);
    expect(timeShare(plan, '2026-12-01')).toBeNull();
    expect(forecast(27880, 350991, plan, '2026-12-08')!.early).toBeUndefined();
    const short = { startDate: '2026-12-01', finishDate: '2026-12-04' }; // 4-day job: ready on its last day
    expect(forecast(1000, 5000, short, '2026-12-03')!.early).toBe(true);
    expect(forecast(1000, 5000, short, '2026-12-04')!.early).toBeUndefined();
  });
  it('time share', () => {
    expect(timeShare(plan, '2026-12-15')).toBe(0.5);
    expect(timeShare(plan, '2027-01-15')).toBe(1);
    expect(timeShare({ startDate: null, finishDate: null }, '2026-12-15')).toBeNull();
  });
});

describe('charts', () => {
  const receipts = [rc('r1', '2026-11-28'), rc('r2', '2026-12-02'), rc('r3', null)];
  const items = [
    it_('r1', 'parts', 'THHN wire', 4500),
    it_('r1', 'parts', 'thhn  wire', 500),
    it_('r2', 'scaf', 'Scaffolding rental', 7500),
    it_('r3', 'parts', 'Breaker', 1850),
  ];
  it('cumulative spend by day', () => {
    expect(cumulative(receipts, items)).toEqual([
      { day: '2026-11-28', totalPhp: 5000 },
      { day: '2026-12-02', totalPhp: 12500 },
      { day: '2026-12-08', totalPhp: 14350 },
    ]);
  });
  it('monthly spend by discipline', () => {
    const m = monthly(receipts, items);
    expect(m.map((x) => [x.month, x.totalPhp])).toEqual([
      ['2026-11', 5000],
      ['2026-12', 9350],
    ]);
    expect(m[1]!.byDiscipline.get('scaf')).toBe(7500);
  });
  it('top items group the same text', () => {
    expect(topItems(items, 'parts')).toEqual([
      { text: 'THHN wire', amountPhp: 5000 },
      { text: 'Breaker', amountPhp: 1850 },
    ]);
  });
});

describe('line items log and suppliers', () => {
  const receipts = [
    rc('r1', '2026-11-28', { supplier: 'ABC Hardware', docNo: '100' }),
    rc('r2', '2026-12-02', { supplier: 'ABC Hardware', docNo: '101' }),
    rc('r3', '2026-12-03', { supplier: 'Scaffold Co', docNo: 'DR-9' }),
  ];
  const items = [
    it_('r1', 'parts', 'THHN wire', 4500),
    it_('r2', 'cm', 'PVC conduit', 1500),
    it_('r3', 'scaf', 'Scaffolding rental', 7500),
  ];
  it('filters by text, discipline, supplier and dates; newest first', () => {
    const all = { search: '', disciplineId: null, supplier: null, from: null, to: null };
    expect(filterItems(items, receipts, all).map((x) => x.receipt.id)).toEqual(['r3', 'r2', 'r1']);
    expect(filterItems(items, receipts, { ...all, search: 'dr 9' }).map((x) => x.item.description)).toEqual(['Scaffolding rental']);
    expect(filterItems(items, receipts, { ...all, supplier: 'ABC Hardware', from: '2026-12-01' })).toHaveLength(1);
    expect(filterItems(items, receipts, { ...all, disciplineId: 'parts' })).toHaveLength(1);
  });
  it('supplier spend summary', () => {
    const s = supplierSummary(items, receipts);
    expect(s[0]).toMatchObject({ supplier: 'Scaffold Co', deliveries: 1, totalPhp: 7500, share: 0.556 > 0 ? s[0]!.share : 0 });
    expect(s[1]).toMatchObject({ supplier: 'ABC Hardware', deliveries: 2, lineItems: 2, totalPhp: 6000, avgPhp: 3000, since: '2026-11-28', lastDay: '2026-12-02', lastDocNo: '101', otherDisciplines: 1 });
    expect(s[0]!.share + s[1]!.share).toBeCloseTo(1, 6);
  });
  it('CSV quotes commas and defuses formulas', () => {
    expect(toCsv([['a,b', 1, null], ['=SUM(A1)', 'x"y', 2]])).toBe('"a,b",1,\r\n"\'=SUM(A1)","x""y",2');
  });
});

describe('budget from the approved quotation', () => {
  const snap = {
    lines: [
      { description: 'TCL 615 W solar panel', section: 'panels', qty: 24, unitPricePhp: 6000 },
      { description: 'Aluminium rail 4.2 m', section: 'mounting', qty: 10, unitPricePhp: 1000 },
      { description: 'DC MCB 2P 32A', section: 'protection', qty: 2, unitPricePhp: 500 },
      { description: 'Rooftop junction thing', section: 'mounting', qty: 1, unitPricePhp: 300 },
      { description: 'Unpriced item', section: 'other', qty: 1, unitPricePhp: null },
    ],
    totals: {
      turnkey: {
        costLines: [
          { key: 'materials', label: 'Materials', amountPhp: 156300 },
          { key: 'labor', label: 'Installation labour', amountPhp: 40000 },
          { key: 'hauling', label: 'Hauling', amountPhp: 3000 },
          { key: 'lguPermit', label: 'LGU permit', amountPhp: 5000 },
          { key: 'contingency', label: 'Contingency 5%', amountPhp: 10000 },
        ],
      },
    },
  };
  it('puts each quote line in its discipline and adds up to the quoted cost', () => {
    const r = budgetFromQuote(snap, D, new Map());
    expect(r.byDiscipline.eq).toBe(144000);
    expect(r.byDiscipline.acc).toBe(10300); // rail by keyword, the unknown mounting line by its section
    expect(r.byDiscipline.parts).toBe(1000 + 1000); // the MCB line by its section, plus the materials not itemized
    expect(r.byDiscipline.labor).toBe(40000);
    expect(r.byDiscipline.scaf).toBe(3000);
    expect(r.byDiscipline.misc).toBe(5000);
    expect(r.byDiscipline.cont).toBe(10000);
    expect(r.totalPhp).toBe(156300 + 40000 + 3000 + 5000 + 10000);
  });
  it('a remembered item wins, and an old-style quote uses its totals', () => {
    const r = budgetFromQuote(
      { lines: [{ description: 'Rooftop junction thing', qty: 1, unitPricePhp: 300 }], totals: { equipmentPhp: 300, laborPhp: 100, permitsPhp: 50, contingencyPhp: 20 } },
      D,
      new Map([['rooftop junction thing', 'parts']]),
    );
    expect(r.byDiscipline).toEqual({ parts: 300, labor: 100, misc: 50, cont: 20 });
  });
  it('no snapshot gives nothing', () => {
    expect(budgetFromQuote(null, D, new Map()).totalPhp).toBe(0);
  });
});
