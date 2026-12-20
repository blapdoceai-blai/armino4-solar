import { describe, expect, it } from 'vitest';
import { materialsListHtml, pricedMaterialsListHtml, withoutPrice } from '../src/materials-list';
import { compute } from '../src/compute';
import { referenceProject } from '../src/state';

describe('materials list without prices (Billy 2026-12-01)', () => {
  it('takes prices out of item names', () => {
    expect(withoutPrice('SOEASY aluminium rail 2.4 m (₱480 + 12% VAT)')).toBe('SOEASY aluminium rail 2.4 m');
    expect(withoutPrice('Rail connector ₱43 + 12% VAT')).toBe('Rail connector');
    expect(withoutPrice('JA Solar 630 W panel')).toBe('JA Solar 630 W panel');
  });

  it('lists every item with qty and supplier, and no peso amounts', () => {
    const p = referenceProject();
    const v = compute(p).options.find((o) => o.option.label === 'Best')!;
    const html = materialsListHtml({ lines: v.bom.lines, clientName: 'Test Client', option: 'Best', date: '2026-12-01' });
    expect(html).not.toMatch(/₱|PHP\s?\d/);
    for (const l of v.bom.lines.filter((x) => x.qty > 0)) expect(html).toContain(`<td class="q">${Number.isInteger(l.qty) ? l.qty : ''}`);
    expect(html).toContain('Materials list');
    expect(html).toContain('counter(pages)');
    expect(html).toContain('size: A4');
    expect((html.match(/<tr><td class="n">/g) ?? []).length).toBe(v.bom.lines.filter((x) => x.qty > 0).length);
  });
});

describe('materials list with prices (Billy 2026-12-02)', () => {
  const p = referenceProject();
  const v = compute(p).options.find((o) => o.option.label === 'Best')!;
  const html = pricedMaterialsListHtml({ lines: v.bom.lines, clientName: 'Test Client', option: 'Best', companyName: 'BLA', logoUrl: 'https://x/logo.png', date: '2026-12-02' });
  const money = (x: number) => `₱${x.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  it('shows every kept line with unit price, line total, supplier and price date', () => {
    const kept = v.bom.lines.filter((x) => x.qty > 0);
    expect((html.match(/<tr(?: class="np")?><td class="n">/g) ?? []).length).toBe(kept.length);
    for (const l of kept.filter((x) => x.unitPricePhp != null)) {
      expect(html).toContain(money(l.unitPricePhp!));
      expect(html).toContain(money(l.unitPricePhp! * l.qty));
      if (l.priceDate) expect(html).toContain(l.priceDate);
    }
  });

  it('carries section subtotals, supplier totals and the priced grand total of the purchasing list', () => {
    for (const t of Object.values(v.bom.sectionTotals)) expect(html).toContain(money(t!));
    for (const [sup, t] of Object.entries(v.bom.bySupplier)) {
      expect(html).toContain(sup);
      expect(html).toContain(money(t));
    }
    expect(html).toContain(`Priced grand total</td><td class="q">`);
    expect(html).toContain(money(v.bom.totalPhp));
  });

  it('lists the buy-elsewhere items, the logo, A4 and page numbers', () => {
    for (const l of v.bom.unpricedLines.filter((x) => x.qty > 0)) expect(html).toContain(l.description.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
    expect(html).toContain('Buy elsewhere (not priced)');
    expect(html).toContain('<img src="https://x/logo.png"');
    expect(html).toContain('size: A4');
    expect(html).toContain('counter(pages)');
    expect(html).toContain('INTERNAL');
  });
});
