import { describe, expect, it } from 'vitest';
import { catalog, computeProject, offers, pickPrices } from '../src/index.js';
import * as lists from '../src/catalog/supplier-lists-2026-11-30.js';
import { REV_B_INPUT } from './rev-b.js';

const ALL = pickPrices([...catalog.PRICES, ...offers.OFFERS]);
const of = (id: string) => ALL.find((x) => x.itemId === id)!;

describe('cheapest price per item', () => {
  it('one price per item, the lowest, newest on a tie', () => {
    const e = (itemId: string, supplier: string, unitPricePhp: number, priceDate = '2026-11-01') => ({ itemId, supplier, unitPricePhp, priceDate, description: itemId });
    const r = pickPrices([e('x', 'A', 10), e('x', 'B', 8), e('y', 'A', 5, '2026-10-01'), e('y', 'B', 5, '2026-11-01')], []);
    expect(r.find((p) => p.itemId === 'x')!.supplier).toBe('B');
    expect(r.find((p) => p.itemId === 'y')!.supplier).toBe('B');
  });

  it('mounting comes from one supplier as a set', () => {
    const ids = ['goomax-rail-2400', 'goomax-lfoot-tek75', 'goomax-mid-30', 'goomax-end-30', 'goomax-splice', 'goomax-ground-lug', 'goomax-earth-clip'];
    const sup = new Set(ids.map((id) => of(id).supplier));
    expect(sup.size).toBe(1);
    // SOEASY's set is cheaper with VAT, even though its lug (₱42.56) costs more than GOOMAX's (₱30).
    expect([...sup][0]).toBe(offers.SOLAR_PRICELIST);
    expect(of('goomax-ground-lug').unitPricePhp).toBe(42.56);
  });

  it('keeps Prime Tech where it is cheaper, and prices protection parts from 1SOLARMAN', () => {
    expect(of('leader-dc6-red-100m').supplier).toBe(catalog.SUPPLIER); // ₱6,600 vs ₱7,200
    expect(of('goodwe-gw12k-es-c10').unitPricePhp).toBe(86000); // unconfirmed GoodWe offers are left out
    expect(of('dah-640').unitPricePhp).toBe(5900);
    expect(of('dc-isolator').supplier).toBe(offers.ONESOLARMAN);
  });

  it('offers match the transcribed lists (Solar Pricelist + 12% VAT)', () => {
    const items = lists.SUPPLIER_LISTS.flatMap((l) => l.items);
    const sp = (id: string) => items.find((x) => x.id === id)!.pricePhp;
    expect(of('goomax-rail-2400').unitPricePhp).toBeCloseTo(sp('sp-soeasy-rail-2400') * 1.12, 2);
    expect(offers.OFFERS.find((x) => x.itemId === 'battery-mccb')!.unitPricePhp).toBe(sp('1sm-suntree-dc-mccb-2p-250a'));
    expect(offers.OFFERS.find((x) => x.itemId === 'dc-spd-600v')!.unitPricePhp).toBe(sp('1sm-suntree-dc-spd-2p-600v'));
  });

  it('the BOM prices the protection parts it can and picks the SPD by voltage', () => {
    const r = computeProject({ ...REV_B_INPUT, prices: ALL });
    const lines = r.options[1]!.bom.lines;
    const spd = lines.find((l) => l.itemId === 'dc-spd')!;
    expect(spd.unitPricePhp).toBe(1000); // Ucpv needed ≈ 482 V → the 600 V SPD
    expect(spd.description).toMatch(/Suntree.*600V.*Ucpv ≥ \d+ V/);
    for (const id of ['dc-isolator', 'battery-mccb', 'ac-mcb-63']) expect(lines.find((l) => l.itemId === id)?.unitPricePhp).toBeGreaterThan(0);
    expect(lines.find((l) => l.itemId === 'pv-string-fuse')?.unitPricePhp).toBeNull();
    // Mounting is cheaper than Prime Tech's GOOMAX set.
    const old = computeProject(REV_B_INPUT).options[1]!.bom;
    expect(r.options[1]!.bom.sectionTotals.mounting!).toBeLessThan(old.sectionTotals.mounting!);
  });
});
