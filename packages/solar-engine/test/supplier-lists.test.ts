import { describe, expect, it } from 'vitest';
import { catalog } from '../src/index.js';
import * as supplierLists from '../src/catalog/supplier-lists-2026-11-30.js';

describe('supplier price lists 2026-11-30', () => {
  const all = supplierLists.SUPPLIER_LISTS.flatMap((l) => l.items);
  it('has unique ids and positive prices', () => {
    expect(new Set(all.map((x) => x.id)).size).toBe(all.length);
    for (const x of all) expect(x.pricePhp).toBeGreaterThan(0);
  });
  it('every comparison row points at real items', () => {
    const ids = new Set(all.map((x) => x.id));
    for (const c of supplierLists.PRICE_COMPARISON) {
      if (c.primetech) expect(catalog.PRICES.some((p) => p.itemId === c.primetech), c.primetech).toBe(true);
      if (c.solarPricelist) expect(ids.has(c.solarPricelist), c.solarPricelist).toBe(true);
      if (c.oneSolarman) expect(ids.has(c.oneSolarman), c.oneSolarman).toBe(true);
    }
  });
  it('keeps the suspicious entries flagged', () => {
    const flagged = all.filter((x) => x.flag).map((x) => x.id);
    for (const id of ['sp-goodwe-50kw-ongrid', '1sm-hdpe-3-4-m', '1sm-suntree-dc-mcb-2p-25a']) expect(flagged).toContain(id);
  });
});
