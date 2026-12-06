import type { SupplierArea } from './regions.js';

export type BomSection = 'panels' | 'inverter' | 'battery' | 'mounting' | 'dc' | 'protection' | 'ac' | 'earthing' | 'other';

export interface PriceEntry {
  itemId: string;
  description: string;
  unitPricePhp: number;
  supplier: string;
  /** Date of the price list (ISO). */
  priceDate: string;
  validUntil?: string;
  /** The price holds only from this quantity (e.g. by the pallet of 36). */
  minQty?: number;
  /** Where the supplier delivers (supplier regions, 2026-12-04); absent = not known (dev prices, tests). */
  area?: SupplierArea;
  /** Set by regionalOffers when no supplier in the job's region has the item: where it comes from. */
  shipFrom?: string;
}

export interface BomLine {
  itemId: string;
  description: string;
  section: BomSection;
  qty: number;
  unitPricePhp: number | null; // null = buy elsewhere / not priced yet
  supplier: string | null;
  source: 'engine' | 'manual';
  priceDate?: string;
  /** For the installer, not the client: e.g. a pallet price used below the pallet quantity. */
  note?: string;
  /**
   * The catalog item whose supplier price this line uses, when it differs from `itemId` (a sized part such
   * as 'battery-mccb-225' priced for the 'battery-mccb' line). Saved as the line's catalog item so price
   * alerts follow the item the supplier actually sells (6 Dec 2026: new quotes were flagged "no longer listed").
   */
  pricedItemId?: string;
}

export interface Bom {
  lines: BomLine[];
  sectionTotals: Partial<Record<BomSection, number>>;
  bySupplier: Record<string, number>;
  totalPhp: number;
  unpricedLines: BomLine[];
}

export function priceLine(
  itemId: string,
  qty: number,
  section: BomSection,
  prices: PriceEntry[],
  source: BomLine['source'] = 'engine',
): BomLine {
  const p = prices.find((x) => x.itemId === itemId);
  return {
    itemId,
    description: p?.description ?? itemId,
    section,
    qty,
    unitPricePhp: p?.unitPricePhp ?? null,
    supplier: p?.supplier ?? null,
    source,
    priceDate: p?.priceDate,
    ...(p ? minQtyNote(p, qty) : {}),
  };
}

export function totalBom(lines: BomLine[]): Bom {
  const sectionTotals: Partial<Record<BomSection, number>> = {};
  const bySupplier: Record<string, number> = {};
  let totalPhp = 0;
  for (const l of lines) {
    if (l.unitPricePhp == null || l.qty === 0) continue;
    const amt = l.qty * l.unitPricePhp;
    sectionTotals[l.section] = (sectionTotals[l.section] ?? 0) + amt;
    const sup = l.supplier ?? 'unknown';
    bySupplier[sup] = (bySupplier[sup] ?? 0) + amt;
    totalPhp += amt;
  }
  return { lines, sectionTotals, bySupplier, totalPhp, unpricedLines: lines.filter((l) => l.unitPricePhp == null) };
}

/**
 * Items that must come from one supplier as a set: rails, clamps and connectors of different
 * brands may not fit together. The basket weights are a typical row of 8 panels and only decide
 * which supplier's set is cheaper.
 */
export const PRICE_GROUPS: { name: string; basket: Record<string, number> }[] = [
  {
    name: 'mounting',
    basket: {
      'goomax-rail-2400': 2,
      'goomax-lfoot-tek75': 6,
      'goomax-mid-30': 14,
      'goomax-end-30': 4,
      'goomax-splice': 1,
      'goomax-ground-lug': 2,
      'goomax-earth-clip': 8,
    },
  },
];

/** Installer note when a price needs more than the job's quantity. */
export function minQtyNote(p: PriceEntry, qty: number): { note: string } | {} {
  const notes = [
    p.minQty && qty < p.minQty ? `${p.supplier} gives this price from ${p.minQty} pcs; this job needs ${qty}. Ask for the per-piece price.` : '',
    // Supplier regions (2026-12-04): no supplier serving the job's region has it.
    p.shipFrom ? `From ${p.shipFrom}, add shipping: no supplier in this job's region has it.` : '',
  ].filter(Boolean);
  return notes.length ? { note: notes.join(' ') } : {};
}

/**
 * One price per item from several suppliers' offers (Billy, 2026-11-30: cheapest per item,
 * VAT-adjusted before it gets here). A group (mounting) goes to the supplier whose whole set is
 * cheapest; other items take the lowest price, the newest list on a tie.
 */
export function pickPrices(offers: PriceEntry[], groups = PRICE_GROUPS, qty: Record<string, number> = {}): PriceEntry[] {
  // A minimum-quantity price (pallet) counts only when the job reaches it. With no other offer
  // for the item it is kept, and the BOM line says the quantity is short (minQtyNote).
  const all = new Map<string, PriceEntry[]>();
  for (const o of offers) all.set(o.itemId, [...(all.get(o.itemId) ?? []), o]);
  const byItem = new Map<string, PriceEntry[]>();
  for (const [id, xs] of all) {
    const ok = xs.filter((o) => !o.minQty || (qty[id] ?? 0) >= o.minQty);
    byItem.set(id, ok.length ? ok : xs);
  }
  const best = (xs: PriceEntry[]) =>
    [...xs].sort((a, b) => a.unitPricePhp - b.unitPricePhp || b.priceDate.localeCompare(a.priceDate))[0]!;
  const chosen = new Map<string, PriceEntry>();
  for (const g of groups) {
    const items = Object.keys(g.basket);
    const suppliers = [...new Set(items.flatMap((id) => (byItem.get(id) ?? []).map((o) => o.supplier)))];
    const full = suppliers
      .filter((s) => items.every((id) => byItem.get(id)?.some((o) => o.supplier === s)))
      .map((s) => {
        const set = items.map((id) => best(byItem.get(id)!.filter((o) => o.supplier === s)));
        return { set, cost: set.reduce((sum, o) => sum + o.unitPricePhp * g.basket[o.itemId]!, 0) };
      })
      .sort((a, b) => a.cost - b.cost)[0];
    for (const o of full?.set ?? []) chosen.set(o.itemId, o);
  }
  for (const [id, xs] of byItem) if (!chosen.has(id)) chosen.set(id, best(xs));
  return [...chosen.values()];
}
