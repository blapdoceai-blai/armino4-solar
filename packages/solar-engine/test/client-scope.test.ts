import { describe, expect, it } from 'vitest';
import { buildQuoteDocument, catalog, computeProject, DEFAULT_PRICING, DEFAULT_TERMS, quoteOptionFromProject, scopeOfWork, totalTaxLine, type QuoteDocInput } from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

// 6 Dec 2026 (Billy): the client copy keeps every description but no amount per line, only the total.
const result = computeProject(REV_B_INPUT);
const options = result.options.map((po) =>
  quoteOptionFromProject(po, { designId: `d-${po.option.label}`, panel: catalog.TCL_615, batteryName: catalog.TIANNENG_16.model }),
);
const input = (over: Partial<QuoteDocInput['terms']> = {}, exportMode: 'net-metering' | 'zero-export' = 'net-metering'): QuoteDocInput => ({
  company: { name: 'Test Installer', address: 'Quezon City', contact: '0917 000 0000' },
  client: { name: 'Reference residence', address: null },
  monthlyUseKwh: result.consumption.monthlyKwh,
  monthlyBillPhp: result.consumption.monthlyPhp,
  assumptions: { ratePhpPerKwh: 16.82, rateDate: '2026-11', peakSunHours: 4.5, derating: 0.8, nightShare: 0.4, exportMode, exportCreditPhpPerKwh: 10.63 } as QuoteDocInput['assumptions'],
  options,
  selected: 'Best',
  terms: { ...DEFAULT_TERMS, markupPct: 0.2, laborPhp: 60000, permitsPhp: 15000, contingencyPct: 0.05, issuedOn: '2026-12-06', ...over },
  quoteNo: 'Q-2026-0099',
});
const PESO = /₱|\bPHP\b|\d{1,3},\d{3}/;

describe('client copy scope of work (total only)', () => {
  const doc = buildQuoteDocument(input({ pricing: { ...DEFAULT_PRICING, netMetering: true } }));

  it('describes every price line of a turnkey quote without any amount', () => {
    const titles = doc.scope.map((s) => s.title);
    expect(doc.price.map((p) => p.label)).toEqual(expect.arrayContaining(['Inverter', 'Battery', 'Net metering', 'Mobilization']));
    for (const t of ['Solar panels', 'Inverter', 'Battery', 'Wiring and protection', 'Installation labour', 'Testing and commissioning', 'Net metering service', 'Mobilization'])
      expect(titles).toContain(t);
    for (const s of doc.scope) expect(`${s.title} ${s.detail}`).not.toMatch(PESO);
  });

  it('names the selected equipment in the descriptions', () => {
    const inv = doc.system.find((r) => r.label === 'Inverter')!.value;
    expect(doc.scope.find((s) => s.title === 'Inverter')!.detail).toContain(inv);
    expect(doc.scope.find((s) => s.title === 'Solar panels')!.detail).toContain(doc.system[0]!.value);
  });

  it('says VAT is included under the total on a VAT-registered quote', () => {
    expect(doc.price.some((p) => p.label === 'VAT 12%' && p.amountPhp > 0)).toBe(true);
    expect(doc.taxLine).toBe('Total price, VAT 12% included.');
  });

  it('zero export lists permits and PEE plans, not the net metering service', () => {
    const z = buildQuoteDocument(input({ pricing: { ...DEFAULT_PRICING, netMetering: false } }, 'zero-export'));
    const titles = z.scope.map((s) => s.title);
    expect(titles).toContain('Permits and PEE plans');
    expect(titles).not.toContain('Net metering service');
  });

  it('older markup quotes get the same descriptions', () => {
    const m = buildQuoteDocument(input());
    expect(m.scope.map((s) => s.title)).toEqual(expect.arrayContaining(['Installation labour', 'Net metering service']));
    for (const s of m.scope) expect(s.detail).not.toMatch(PESO);
  });

  it('tax line: VAT label with amount, non-VAT note, or nothing', () => {
    expect(totalTaxLine([{ label: 'VAT 12%', amountPhp: 100 }])).toBe('Total price, VAT 12% included.');
    expect(totalTaxLine([], 'No VAT: we are not VAT-registered (non-VAT), so no VAT is added to this price.')).toMatch(/No VAT/);
    expect(totalTaxLine([{ label: 'Equipment and materials', amountPhp: 1 }])).toBeNull();
  });

  it('a discount is mentioned as already deducted, with no amount', () => {
    const s = scopeOfWork({ price: [{ label: 'Special discount', amountPhp: -5000 }], system: [] });
    expect(s.at(-1)).toEqual({ title: 'Special discount', detail: 'Already deducted from the total price.' });
  });
});
