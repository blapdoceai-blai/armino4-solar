import { describe, expect, it } from 'vitest';
import { buildQuoteDocument, DEFAULT_PRICING, quoteOptionFromProject } from '@armino4/solar-engine';
import { compute } from '../src/compute';
import { referenceProject } from '../src/state';
import { clientQuoteTerms, optionQuoteRows, unpricedMainLines, unpricedSmallCount } from '../src/option-prices';

const p = referenceProject();
const c = compute(p);

function quoteDocTotals(terms: ReturnType<typeof clientQuoteTerms>['terms']) {
  const options = c.options.map((v) =>
    quoteOptionFromProject({ option: v.option, bom: v.bom, savings: v.savings }, { designId: '', panel: v.option.panel, batteryName: v.option.battery.model, overrides: p.overrides }),
  );
  return Object.fromEntries(
    options
      .filter((o) => o.label !== 'Near-zero' || o.nearZero?.reached)
      .map((o) => {
        const d = buildQuoteDocument({
          quoteNo: 'T',
          company: { name: 'Co' },
          client: { name: 'Cl' },
          monthlyUseKwh: c.consumption.monthlyKwh,
          monthlyBillPhp: c.consumption.monthlyPhp,
          assumptions: p.assumptions,
          options,
          selected: o.label,
          terms,
        } as Parameters<typeof buildQuoteDocument>[0]);
        return [o.label, d.totals.totalPhp];
      }),
  );
}

describe('quote price beside each option name (Sizing)', () => {
  it('VAT company: the Sizing price is the quote PDF total, VAT included', () => {
    const { terms } = clientQuoteTerms(p, null, { ...DEFAULT_PRICING, taxMode: 'vat' });
    const rows = optionQuoteRows(p, c, terms);
    const pdf = quoteDocTotals(terms);
    for (const r of rows.filter((r) => r.label in pdf)) {
      expect(r.totalWithVatPhp).toBe(pdf[r.label]);
      expect(r.totalPhp).toBe(pdf[r.label]);
      expect(r.vatPhp).toBeGreaterThan(0);
    }
  });

  it('Non-VAT company: Sizing still shows the price with 12% VAT; the quote total stays Non-VAT', () => {
    const { terms } = clientQuoteTerms(p, null, { ...DEFAULT_PRICING, taxMode: 'non-vat', percentageTaxPct: 0.03 });
    const rows = optionQuoteRows(p, c, terms);
    const pdf = quoteDocTotals(terms);
    const good = rows.find((r) => r.label === 'Good')!;
    expect(good.totalPhp).toBe(pdf.Good);
    expect(good.vatPhp).toBeGreaterThan(0);
    expect(good.totalWithVatPhp).toBeGreaterThan(good.totalPhp);
    const vatRows = optionQuoteRows(p, c, clientQuoteTerms(p, null, { ...DEFAULT_PRICING, taxMode: 'vat' }).terms);
    expect(good.totalWithVatPhp).toBe(vatRows.find((r) => r.label === 'Good')!.totalPhp);
  });

  it('flags an option whose panel, inverter or battery has no price', () => {
    const { terms } = clientQuoteTerms(p, null, DEFAULT_PRICING);
    const rows = optionQuoteRows(p, c, terms);
    for (const r of rows) {
      const v = c.options.find((x) => x.option.label === r.label)!;
      const ids = [v.option.panel.id, v.option.inverter.id, v.option.battery.id];
      const main = v.bom.lines.filter((l) => ids.includes(l.itemId) && l.qty > 0 && l.unitPricePhp == null);
      expect(r.unpricedMain.length > 0).toBe(main.length > 0);
    }
  });
});

describe('small items with no price (Billy 27 Dec 2026)', () => {
  it('brackets, lugs and bolts never hold back the price, and are only counted', () => {
    const v = c.options[0]!;
    const ids = [v.option.panel.id, v.option.inverter.id, v.option.battery.id];
    const small = v.bom.lines.filter((l) => !ids.includes(l.itemId) && l.qty > 0 && l.unitPricePhp == null);
    expect(small.some((l) => l.itemId === 'inverter-wall-backing')).toBe(true);
    const edits = Object.fromEntries(ids.map((id) => [`Good:${id}`, { unitPricePhp: 1000 }]));
    const priced = compute({ ...p, bomEdits: edits }).options[0]!;
    expect(unpricedMainLines(priced)).toEqual([]);
    expect(unpricedSmallCount(priced)).toBe(small.length);
  });
  it('a missing battery price is still named', () => {
    const v = c.options[0]!;
    const e = compute({ ...p, bomEdits: { [`Good:${v.option.battery.id}`]: { unitPricePhp: null } } }).options[0]!;
    expect(unpricedMainLines(e).map((l) => l.kind)).toContain('battery');
  });
});

describe('add your price (Sizing -> Purchasing list)', () => {
  it('names the unpriced panel by BOM item id, and the focus is taken once', async () => {
    const { focusBomPrice, takeBomFocus } = await import('../src/bom-focus');
    const good = c.options[0]!;
    const panelLine = good.bom.lines.find((l) => l.itemId === good.option.panel.id)!;
    const edited = compute({ ...p, bomEdits: { [`Good:${panelLine.itemId}`]: { unitPricePhp: null } } });
    const row = optionQuoteRows(p, edited, clientQuoteTerms(p, null, DEFAULT_PRICING).terms).find((r) => r.label === 'Good')!;
    expect(row.unpricedMainIds).toContain(panelLine.itemId);
    expect(row.unpricedMain).toContain(panelLine.description);
    focusBomPrice(panelLine.itemId);
    expect(takeBomFocus()).toBe(panelLine.itemId);
    expect(takeBomFocus()).toBeNull();
  });
});
