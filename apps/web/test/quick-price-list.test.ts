import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { xlsxSheets } from '../src/cloud/priceListUpload';
import { isQuickPriceList, parseQuickPriceList, parseQuickRows, quickType } from '../src/cloud/quickPriceList';
import { isSupplierForm } from '../src/cloud/supplierForm';

const file = (p: string) => {
  const b = readFileSync(fileURLToPath(new URL(p, import.meta.url)));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
};

describe('quick price list template', () => {
  it('the blank template is recognised, every column heading is found, and the example row is ignored', async () => {
    const sheets = await xlsxSheets(file('../public/ARMINO4_Quick_Price_List.xlsx'));
    expect(isQuickPriceList(sheets)).toBe(true);
    expect(isSupplierForm(sheets)).toBe(false);
    const r = parseQuickPriceList(sheets);
    expect(r.lines).toEqual([]);
    expect(r.notes).toContain('No filled-in rows under the headings.');
    expect(r.notes.some((n) => n.includes('not found'))).toBe(false);
  });

  it('reads a filled-in template: supplier, date and each line with type, VAT, stock and minimum order', async () => {
    const r = parseQuickPriceList(await xlsxSheets(file('./fixtures/quick-price-list-filled.xlsx')));
    expect(r.supplierName).toBe('Angel Solar New Energy Corp');
    expect(r.priceDate).toBe('2026-12-15');
    expect(r.lines.map((l) => [l.category, l.brand, l.model, l.price, l.vatIncluded, l.stock, l.minQty, l.listPrice])).toEqual([
      ['panel', 'Jinko', 'JKM630N-66HL4M-BDV', 5750, true, 'in_stock', 36, false],
      ['inverter', 'Solis', 'S6-EH1P8K-L-PLUS', 57000, false, 'on_order', null, false],
      ['panel', 'Trina', 'TSM-625NEG19RC.20', 5800, null, 'in_stock', null, true],
      ['protection', 'Suntree', 'SDB1-63 2P 32A', 450, true, 'in_stock', null, false],
    ]);
    expect(r.lines[2]!.remarks).toBe('pallet of 36');
    expect(r.notes.find((n) => n.startsWith('Row 14'))).toContain('type the price in pesos');
    expect(r.notes.some((n) => n.includes('list / retail price'))).toBe(true);
    expect(r.notes.some((n) => n.includes('does not say whether VAT'))).toBe(true);
  });

  it('understands typed-in types', () => {
    expect(quickType('Solar panels')).toBe('panel');
    expect(quickType('Hybrid inverter')).toBe('inverter');
    expect(quickType('MC4 connector')).toBe('cable');
    expect(quickType('SPD')).toBe('protection');
    expect(quickType('')).toBeNull();
  });

  it('reads prices typed into the boxes on the page (blank items skipped, incomplete ones named)', () => {
    const r = parseQuickRows([
      { where: 'Item 1', values: { type: 'Inverter', brand: 'Solis', model: 'S6-EH1P8K-L-PLUS', price: '57,000', vat: 'No – 12% VAT will be added', stock: '' } },
      { where: 'Item 2', values: { type: '', brand: '', model: '', price: '' } },
      { where: 'Item 3', values: { type: 'Panel', brand: 'Jinko', model: '', price: '5800' } },
    ]);
    expect(r.lines.map((l) => [l.where, l.category, l.price, l.vatIncluded, l.stock])).toEqual([['Item 1', 'inverter', 57000, false, 'in_stock']]);
    expect(r.notes[0]).toBe('Item 3 (Jinko) left out: type the brand and the full model code.');
  });
});
