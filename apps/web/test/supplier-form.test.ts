import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { xlsxSheets } from '../src/cloud/priceListUpload';
import { blockingProblems, formDate, formNumber, isSupplierForm, parseSupplierForm, perMppt } from '../src/cloud/supplierForm';

const file = (p: string) => {
  const b = readFileSync(fileURLToPath(new URL(p, import.meta.url)));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
};

describe('supplier price form', () => {
  it('the blank form is recognised and its example rows are ignored', async () => {
    const sheets = await xlsxSheets(file('../public/ARMINO4_Supplier_Price_Form.xlsx'));
    expect(sheets.map((s) => s.name)).toEqual(['Instructions', 'Supplier', 'Panels', 'Inverters', 'Batteries', 'Lists']);
    expect(isSupplierForm(sheets)).toBe(true);
    const r = parseSupplierForm(sheets);
    expect(r.lines).toEqual([]);
    expect(r.notes).toContain('No filled-in rows on the Panels, Inverters or Batteries tabs.');
    expect(r.notes.some((n) => n.includes('not found'))).toBe(false); // every header matches the importer
  });

  it('reads a filled-in form: supplier, dates, prices and every datasheet value', async () => {
    const r = parseSupplierForm(await xlsxSheets(file('./fixtures/supplier-form-filled.xlsx')));
    expect(r.supplier.name).toBe('Test Solar Trading');
    expect(r.supplier.address).toBe('123 Rizal Ave., Quezon City');
    expect(r.priceDate).toBe('2026-12-08');
    expect(r.validUntil).toBe('2027-01-31');
    expect(r.lines.map((l) => `${l.category} ${l.brand} ${l.model}`)).toEqual([
      'panel JA Solar JAM66D45-625/LB',
      'panel Acme AC-600',
      'inverter Deye SUN-12K-SG06LP1-EU-CM3',
      'battery Dyness PowerBrick SC',
    ]);
    const [ja, acme, deye, dyness] = r.lines;

    expect(ja!.price).toBe(6720);
    expect(ja!.vatIncluded).toBe(true);
    expect(ja!.minQty).toBe(36);
    expect(ja!.reading).toMatchObject({ watts: 625, vocV: 48.7, vmpV: 40.45, iscA: 16.15, impA: 15.45, tempCoeffVocPct: -0.25, lengthMm: 2382, widthMm: 1134 });
    expect(blockingProblems(ja!)).toEqual([]);
    expect(ja!.priceNote).toBe("12-yr product warranty · PH warranty: maker's PH service center (JA Manila)");

    // Swapped Voc/Vmp and a blank Voc coefficient block adding the product.
    expect(acme!.price).toBe(5500);
    expect(acme!.vatIncluded).toBe(false);
    const acmeBlock = blockingProblems(acme!).map((p) => p.field);
    expect(acmeBlock).toContain('vmpV');
    expect(acmeBlock).toContain('tempCoeffVocPct');

    // Per-MPPT values typed as 2/2/1 and 36/36/18 become one tracker each.
    expect(deye!.reading).toMatchObject({
      phase: 'single',
      batteryType: 'LV',
      batteryVoltageMinV: 40,
      mpptCount: 3,
      mppts: [
        { inputs: 2, maxInputCurrentA: 36, maxIscA: 54 },
        { inputs: 2, maxInputCurrentA: 36, maxIscA: 54 },
        { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 },
      ],
    });
    expect(deye!.stock).toBe('on_order');
    expect(blockingProblems(deye!)).toEqual([]);
    expect(deye!.productNote).toContain('compatible batteries: Dyness PowerBrick SC');

    expect(dyness!.reading).toMatchObject({ nominalV: 51.2, ah: 314, kwh: 16.08, dodPct: 95, inverterBrandsListed: ['Deye', 'GoodWe'] });
    expect(blockingProblems(dyness!)).toEqual([]);
    expect(dyness!.priceNote).toBe('PH warranty: none');
  });

  it('reads the small things suppliers type', () => {
    expect(formNumber('₱6,500.00')).toBe(6500);
    expect(formNumber('48.7 V')).toBe(48.7);
    expect(formNumber('')).toBeNull();
    expect(formNumber('n/a')).toBeNaN();
    expect(perMppt('2')).toEqual([2]);
    expect(perMppt('36+18+18')).toEqual([36, 18, 18]);
    expect(perMppt('2 / 1 / 1')).toEqual([2, 1, 1]);
    expect(perMppt('two')).toEqual([NaN]);
    expect(formDate('46364')).toBe('2026-12-08');
    expect(formDate('2026-12-08')).toBe('2026-12-08');
    expect(formDate('12/8/2026')).toBe('2026-12-08');
    expect(formDate('soon')).toBeNull();
  });

  it('a short form (datasheet columns taken out) still gives prices; new models come from their datasheets', async () => {
    const r = parseSupplierForm(await xlsxSheets(file('./fixtures/supplier-form-short.xlsx')));
    expect(r.lines.map((l) => `${l.category} ${l.brand} ${l.model} ${l.price}`)).toContain('battery Dyness PowerBrick SC 111000');
    expect(r.lines.every((l) => l.shortForm && l.price > 0)).toBe(true);
    // No complaints about blank datasheet values: those come from the datasheet.
    expect(r.lines.flatMap((l) => l.problems).every((p) => ['price', 'vat', 'phWarranty'].includes(p.field))).toBe(true);
    expect(r.notes.some((n) => n.includes('not found'))).toBe(false);
    expect(r.notes.some((n) => n.includes('no datasheet columns'))).toBe(true);
  });
});
