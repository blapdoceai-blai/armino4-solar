import { describe, expect, it } from 'vitest';
import { catalog, offers } from '@armino4/solar-engine';
import { offersFromRows, type ItemRow, type PriceRow } from '../src/cloud/prices';

const item = (id: string, key: string): ItemRow => ({ id, engine_key: key, brand: 'TCL', model: '615 W' });
const row = (over: Partial<PriceRow>): PriceRow => ({
  catalog_item_id: 'i1', price_php: '7000', price_date: '2026-11-28', valid_until: null,
  supplier_name: 'Prime Tech', company_id: null, description: null, min_qty: null, ...over,
});

describe('supplier prices from the database', () => {
  it('turns rows into the same entries the built-in lists hold', () => {
    const all = [...catalog.PRICES, ...offers.OFFERS];
    const items = [...new Set(all.map((o) => o.itemId))].map((k, n) => ({ id: `id${n}`, engine_key: k, brand: null, model: null }));
    const idOf = new Map(items.map((i) => [i.engine_key, i.id]));
    const rows = all.map((o): PriceRow => ({
      catalog_item_id: idOf.get(o.itemId)!, price_php: String(o.unitPricePhp), price_date: o.priceDate,
      valid_until: o.validUntil ?? null, supplier_name: o.supplier, company_id: null, description: o.description,
      min_qty: o.minQty ?? null,
    }));
    expect(offersFromRows(rows, items)).toEqual(all);
  });

  it("a company's own price replaces the shared lists for that item only", () => {
    const out = offersFromRows(
      [row({}), row({ supplier_name: 'Own', company_id: 'c1', price_php: 6500 }), row({ catalog_item_id: 'i2', supplier_name: 'Other' })],
      [item('i1', 'tcl-615'), item('i2', 'other')],
    );
    expect(out.map((o) => [o.itemId, o.supplier, o.unitPricePhp])).toEqual([['tcl-615', 'Own', 6500], ['other', 'Other', 7000]]);
    expect(out[0]!.description).toBe('TCL 615 W');
  });

  it('skips prices for items the engine does not know', () => {
    expect(offersFromRows([row({})], [{ id: 'i1', engine_key: null, brand: null, model: null }])).toEqual([]);
  });
});
