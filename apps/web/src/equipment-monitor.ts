/**
 * Equipment tab (ARMINO4 team only, migration 85): every shared panel, inverter and battery, hidden ones too,
 * with its price, datasheet and whether installers can see it. Billy checks it when a datasheet or price comes in.
 */

export type EquipmentKind = 'panel' | 'inverter' | 'battery';
/** PDF stored in the app, specs typed from a datasheet that was sent (no PDF stored), or nothing. */
export type DatasheetState = 'pdf' | 'specs' | 'none';
/** What installers see: shown, or hidden for no datasheet / no price / waiting for the team's review. */
export type ShownState = 'shown' | 'no-datasheet' | 'no-price' | 'pending';

export interface EquipmentRow {
  id: string;
  type: EquipmentKind;
  brand: string;
  model: string;
  engineKey: string | null;
  status: string;
  hiddenNoPrice: boolean;
  reviewNote: string | null;
  datasheetPath: string | null;
  specsSource: string | null;
  specsReview: string;
  tier1: boolean;
  createdAt: string;
  pricePhp: number | null;
  priceDate: string | null;
  priceSupplier: string | null;
  /** Suppliers with a current shared price. */
  pricedSuppliers: number;
  /** Installers' own prices and dealer prices for one installer: counted, never shown. */
  otherPrices: number;
  designs: number;
  quotes: number;
  lastQuotedAt: string | null;
}

export function datasheetState(r: Pick<EquipmentRow, 'datasheetPath' | 'specsSource'>): DatasheetState {
  if (r.datasheetPath && r.datasheetPath.trim()) return 'pdf';
  if (r.specsSource && r.specsSource.trim()) return 'specs';
  return 'none';
}

/** No datasheet wins over no price: it is the first thing that has to come in (a datasheet alone revives it). */
export function shownState(r: Pick<EquipmentRow, 'status' | 'hiddenNoPrice'>): ShownState {
  if (r.status === 'retired') return 'no-datasheet';
  if (r.status === 'pending') return 'pending';
  if (r.hiddenNoPrice) return 'no-price';
  return 'shown';
}

/** Hidden for both reasons: shown only once both a datasheet and a price are in. */
export const hiddenForBoth = (r: Pick<EquipmentRow, 'status' | 'hiddenNoPrice'>) => r.status === 'retired' && r.hiddenNoPrice;

export const isPriced = (r: Pick<EquipmentRow, 'pricePhp'>) => r.pricePhp != null;

export const SHOWN_TEXT: Record<ShownState, string> = {
  shown: 'Shown',
  'no-datasheet': 'Hidden: no datasheet',
  'no-price': 'Hidden: no price',
  pending: 'Waiting for review',
};

export const DATASHEET_TEXT: Record<DatasheetState, string> = {
  pdf: 'PDF stored',
  specs: 'Specs from a datasheet (no PDF stored)',
  none: 'No datasheet',
};

export const KIND_TEXT: Record<EquipmentKind, string> = { panel: 'Panel', inverter: 'Inverter', battery: 'Battery' };

export interface EquipmentFilter {
  kind: EquipmentKind | 'all';
  price: 'all' | 'priced' | 'unpriced';
  datasheet: 'all' | DatasheetState | 'any';
  shown: 'all' | 'shown' | 'hidden';
  used: 'all' | 'used' | 'unused';
  search: string;
}

export const NO_FILTER: EquipmentFilter = { kind: 'all', price: 'all', datasheet: 'all', shown: 'all', used: 'all', search: '' };

/** Words of the search all found in brand + model + engine id ("deye 12k" finds "Deye SUN-12K-SG01LP1"). */
export function matchesSearch(r: Pick<EquipmentRow, 'brand' | 'model' | 'engineKey'>, search: string): boolean {
  const hay = `${r.brand} ${r.model} ${r.engineKey ?? ''}`.toLowerCase();
  const flat = hay.replace(/[^a-z0-9]/g, '');
  return search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w) || flat.includes(w.replace(/[^a-z0-9]/g, '')));
}

export function filterEquipment(rows: EquipmentRow[], f: EquipmentFilter): EquipmentRow[] {
  return rows.filter((r) => {
    if (f.kind !== 'all' && r.type !== f.kind) return false;
    if (f.price === 'priced' && !isPriced(r)) return false;
    if (f.price === 'unpriced' && isPriced(r)) return false;
    const ds = datasheetState(r);
    if (f.datasheet === 'any' && ds === 'none') return false;
    if (f.datasheet !== 'all' && f.datasheet !== 'any' && ds !== f.datasheet) return false;
    const sh = shownState(r);
    if (f.shown === 'shown' && sh !== 'shown') return false;
    if (f.shown === 'hidden' && sh === 'shown') return false;
    const used = r.designs + r.quotes > 0;
    if (f.used === 'used' && !used) return false;
    if (f.used === 'unused' && used) return false;
    return matchesSearch(r, f.search);
  });
}

export interface EquipmentCounts {
  total: number;
  byKind: Record<EquipmentKind, number>;
  shown: number;
  hiddenNoDatasheet: number;
  hiddenNoPrice: number;
  pending: number;
  priced: number;
  unpriced: number;
  pdf: number;
  specsOnly: number;
  noDatasheet: number;
  used: number;
}

export function countEquipment(rows: EquipmentRow[]): EquipmentCounts {
  const c: EquipmentCounts = {
    total: rows.length,
    byKind: { panel: 0, inverter: 0, battery: 0 },
    shown: 0,
    hiddenNoDatasheet: 0,
    hiddenNoPrice: 0,
    pending: 0,
    priced: 0,
    unpriced: 0,
    pdf: 0,
    specsOnly: 0,
    noDatasheet: 0,
    used: 0,
  };
  for (const r of rows) {
    c.byKind[r.type] += 1;
    const sh = shownState(r);
    if (sh === 'shown') c.shown += 1;
    else if (sh === 'no-datasheet') c.hiddenNoDatasheet += 1;
    else if (sh === 'no-price') c.hiddenNoPrice += 1;
    else c.pending += 1;
    if (isPriced(r)) c.priced += 1;
    else c.unpriced += 1;
    const ds = datasheetState(r);
    if (ds === 'pdf') c.pdf += 1;
    else if (ds === 'specs') c.specsOnly += 1;
    else c.noDatasheet += 1;
    if (r.designs + r.quotes > 0) c.used += 1;
  }
  return c;
}

/** What still has to come in before installers see it ("" when shown). */
export function whatItNeeds(r: EquipmentRow): string {
  const sh = shownState(r);
  if (sh === 'shown') return '';
  if (sh === 'pending') return 'Review it on the Suppliers tab.';
  if (hiddenForBoth(r)) return 'Needs a datasheet and a price to show again.';
  if (sh === 'no-datasheet') return 'Upload its datasheet, or type its values, to show it again.';
  return 'A supplier price shows it again.';
}

/** "Used in 3 designs · 2 quotes" / "Not used". */
export function usedText(r: Pick<EquipmentRow, 'designs' | 'quotes'>): string {
  if (r.designs + r.quotes === 0) return 'Not used';
  const parts: string[] = [];
  if (r.designs) parts.push(`${r.designs} design${r.designs === 1 ? '' : 's'}`);
  if (r.quotes) parts.push(`${r.quotes} quote${r.quotes === 1 ? '' : 's'}`);
  return `Used in ${parts.join(' · ')}`;
}

/** Hidden first (what needs work), then by kind, brand, model. */
export function sortEquipment(rows: EquipmentRow[]): EquipmentRow[] {
  const rank: Record<ShownState, number> = { 'no-datasheet': 0, 'no-price': 1, pending: 2, shown: 3 };
  const kind: Record<EquipmentKind, number> = { panel: 0, inverter: 1, battery: 2 };
  return [...rows].sort(
    (a, b) =>
      rank[shownState(a)] - rank[shownState(b)] ||
      kind[a.type] - kind[b.type] ||
      a.brand.localeCompare(b.brand) ||
      a.model.localeCompare(b.model),
  );
}
