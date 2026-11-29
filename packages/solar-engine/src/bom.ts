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
