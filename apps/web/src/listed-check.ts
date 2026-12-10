/**
 * "Is it already listed?" before a datasheet upload (migration 86). A supplier or the ARMINO4 team types a brand
 * and/or model; the app answers yes (show the products, no upload needed) or no (open the upload).
 */

/** Words that say nothing about which product it is. */
const FILLER = new Set([
  'solar',
  'panel',
  'panels',
  'module',
  'modules',
  'inverter',
  'inverters',
  'hybrid',
  'battery',
  'batteries',
  'lithium',
  'the',
  'and',
  'of',
  'with',
  'kw',
  'w',
  'wp',
  'kwh',
  'wh',
  'ah',
  'v',
  'pv',
  'single',
  'phase',
  'mono',
  'bifacial',
]);

/**
 * The words to look for, as the database compares them (letters and digits, lower case). Units are dropped from
 * numbers so they match however the model is written: "590W" -> "590", "16.07kWh" -> "1607", "12kW" -> "12k"
 * (Deye "SUN-12K-..."), "7.6K" -> "76k". At most 8 words.
 */
export function listedQueryTokens(query: string): string[] {
  const out: string[] = [];
  for (const raw of query.toLowerCase().split(/[^a-z0-9.]+/)) {
    let t = raw.replace(/^\.+|\.+$/g, '');
    if (!t) continue;
    const kw = /^(\d+(?:\.\d+)?)kw$/.exec(t);
    if (kw) t = `${kw[1]}k`;
    else {
      const unit = /^(\d+(?:\.\d+)?)(?:kwh|wh|ah|wp|w|v)$/.exec(t);
      if (unit?.[1]) t = unit[1];
    }
    t = t.replace(/[^a-z0-9]/g, '');
    if (!t || FILLER.has(t)) continue;
    if (t.length < 2 && !/^\d+$/.test(t)) continue;
    if (!out.includes(t)) out.push(t);
    if (out.length === 8) break;
  }
  return out;
}

export interface ListedProduct {
  id: string;
  type: 'panel' | 'inverter' | 'battery';
  name: string;
  status: 'approved' | 'pending' | 'retired';
  hiddenNoPrice: boolean;
  hasDatasheet: boolean;
  specsReview: 'none' | 'unverified' | 'checked';
  /** Any supplier prices it (shared, current). */
  priced: boolean;
  /** Team: cheapest current shared price. Supplier: its own current price only. */
  pricePhp: number | null;
  priceDate: string | null;
  /** Team only. */
  priceSupplier: string | null;
  /** Same full model code as typed. */
  exact: boolean;
}

export type ListedState = 'shown' | 'needs_datasheet' | 'needs_price' | 'pending';

/** Where the product stands for installers. No datasheet wins: the upload is what brings it back. */
export function listedState(p: Pick<ListedProduct, 'status' | 'hiddenNoPrice' | 'hasDatasheet'>): ListedState {
  if (p.status === 'pending') return 'pending';
  if (p.status === 'retired' || !p.hasDatasheet) return 'needs_datasheet';
  if (p.hiddenNoPrice) return 'needs_price';
  return 'shown';
}

export const LISTED_STATE_TEXT: Record<ListedState, string> = {
  shown: 'Listed and shown to installers',
  needs_datasheet: 'Listed, but hidden: no datasheet',
  needs_price: 'Listed, but hidden until a supplier prices it',
  pending: 'Listed, waiting for the ARMINO4 team to review',
};

/** The one thing to do next for this product, for a supplier or the team. */
export function listedNext(p: ListedProduct, team: boolean): string {
  const s = listedState(p);
  if (s === 'needs_datasheet') return 'Upload its datasheet to bring it back.';
  if (s === 'pending') return 'No upload needed. It shows once the team approves it.';
  if (team) {
    return s === 'needs_price' ? 'No upload needed. Upload the supplier price list (Suppliers list above) to show it.' : 'No upload needed.';
  }
  if (p.pricePhp != null) return 'No upload needed. Your price is on it; update it in your Price list if it changed.';
  return s === 'needs_price' ? 'No upload needed. Add your price to it and installers see it.' : 'No upload needed. Add your price to it.';
}

/** The yes/no answer above the list. */
export function listedAnswer(rows: ListedProduct[]): {
  listed: boolean;
  text: string;
} {
  if (!rows.length)
    return {
      listed: false,
      text: 'Not in the list yet. Upload its datasheet below.',
    };
  if (rows.every((r) => listedState(r) === 'needs_datasheet')) {
    return {
      listed: true,
      text: 'Yes, it is listed, but hidden because it has no datasheet. Upload the datasheet to bring it back.',
    };
  }
  const n = rows.length;
  return {
    listed: true,
    text: n === 1 ? 'Yes, it is already listed. No upload needed.' : `Yes, ${n} listed products match. If yours is one of them, no upload is needed.`,
  };
}

export function listedRow(r: Record<string, unknown>): ListedProduct {
  return {
    id: String(r.id),
    type: r.type as ListedProduct['type'],
    name: String(r.name ?? ''),
    status: r.status as ListedProduct['status'],
    hiddenNoPrice: !!r.hidden_no_price,
    hasDatasheet: !!r.has_datasheet,
    specsReview: (r.specs_review as ListedProduct['specsReview']) ?? 'none',
    priced: !!r.priced,
    pricePhp: r.price_php == null ? null : Number(r.price_php),
    priceDate: (r.price_date as string | null) ?? null,
    priceSupplier: (r.price_supplier as string | null) ?? null,
    exact: !!r.exact,
  };
}
