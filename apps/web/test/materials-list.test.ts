import { describe, expect, it } from 'vitest';
import { materialsListHtml, withoutPrice } from '../src/materials-list';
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
