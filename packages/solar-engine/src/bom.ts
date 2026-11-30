export type BomSection = 'panels' | 'inverter' | 'battery' | 'mounting' | 'dc' | 'protection' | 'ac' | 'earthing' | 'other';

export interface PriceEntry {
  itemId: string;
  description: string;
  unitPricePhp: number;
  supplier: string;
  /** Date of the price list (ISO). */
  priceDate: string;
  validUntil?: string;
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

/**
 * One price per item from several suppliers' offers (Billy, 2026-11-30: cheapest per item,
 * VAT-adjusted before it gets here). A group (mounting) goes to the supplier whose whole set is
 * cheapest; other items take the lowest price, the newest list on a tie.
 */
export function pickPrices(offers: PriceEntry[], groups = PRICE_GROUPS): PriceEntry[] {
  const byItem = new Map<string, PriceEntry[]>();
  for (const o of offers) byItem.set(o.itemId, [...(byItem.get(o.itemId) ?? []), o]);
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
