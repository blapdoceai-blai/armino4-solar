/**
 * ARMINO4 Quick Price List (2026-12-15, Billy): one simple Excel sheet a supplier copies its prices into, instead
 * of its own long list. Type, brand, full model code, size, price, price type, VAT, stock, minimum order. Read here
 * cell by cell (no AI read) and matched exactly by brand + model code (match_price_list, migration 60).
 * Columns come from quick-price-list.json, which also generates the .xlsx (scripts/supplier-form/make_quick_price_list.py).
 */
import QPL from './quick-price-list.json';
import type { XlsxSheet } from './priceListUpload';
import { formDate, formNumber } from './supplierForm';
import type { CatalogType, Stock } from './suppliers';

export const QUICK_PRICE_LIST_ID = QPL.formId;

export interface QuickLine {
  /** "Row 12", for messages. */
  where: string;
  category: CatalogType;
  brand: string;
  model: string;
  size: string;
  price: number;
  listPrice: boolean;
  /** null = not chosen. */
  vatIncluded: boolean | null;
  stock: Stock;
  minQty: number | null;
  remarks: string;
}

export interface QuickPriceListResult {
  supplierName: string;
  priceDate: string | null;
  validUntil: string | null;
  lines: QuickLine[];
  notes: string[];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/** True when the workbook is the Quick Price List (its ID is in the title cell). */
export const isQuickPriceList = (sheets: XlsxSheet[]) => sheets.some((s) => s.rows.some((r) => r.cells.some((c) => c.includes('ARMINO4-QPL-'))));

const TYPE_WORDS: [RegExp, CatalogType][] = [
  [/panel|module|\bpv\b/, 'panel'],
  [/inverter/, 'inverter'],
  [/batter|lifepo|\bbms\b/, 'battery'],
  [/mount|rail|clamp|bracket|roof hook/, 'mounting'],
  [/cable|wire|connector|mc4|conduit/, 'cable'],
  [/breaker|protection|fuse|spd|surge|isolator|switch|\bats\b|mccb|mcb/, 'protection'],
  [/other/, 'other'],
];
export function quickType(v: string): CatalogType | null {
  const n = norm(v);
  if (!n) return null;
  return TYPE_WORDS.find(([re]) => re.test(n))?.[1] ?? null;
}

const STOCKS: Record<string, Stock> = { 'in stock': 'in_stock', 'low stock': 'low', 'on order': 'on_order', 'out of stock': 'out_of_stock' };
function quickStock(v: string): Stock | null {
  const n = norm(v);
  if (!n) return 'in_stock';
  const k = Object.keys(STOCKS).find((s) => s === n || s.startsWith(n) || n.startsWith(s));
  return k ? STOCKS[k]! : null;
}
function quickVat(v: string): boolean | null {
  const n = norm(v);
  if (!n) return null;
  if (/^(yes|y|vat inc|incl|inclusive|with vat)/.test(n)) return true;
  if (/^(no|n|vat ex|excl|exclusive|without|plus vat|\+ ?vat)/.test(n)) return false;
  return null;
}

/** Reads the Quick Price List. Throws only when it isn't one. */
export function parseQuickPriceList(sheets: XlsxSheet[]): QuickPriceListResult {
  if (!isQuickPriceList(sheets)) throw new Error('This is not the ARMINO4 Quick Price List.');
  const notes: string[] = [];
  const sheet = sheets.find((s) => norm(s.name) === norm(QPL.sheet)) ?? sheets.find((s) => s.rows.some((r) => r.cells.some((c) => norm(c) === 'full model code')))!;

  const field = (label: string) => (sheet.rows.find((r) => norm(r.cells[0] ?? '') === norm(label))?.cells[1] ?? '').trim();
  const supplierName = field('Supplier name');
  const priceDate = formDate(field('Price date'));
  const validUntil = formDate(field('Prices valid until'));
  if (!supplierName) notes.push('The supplier name at the top is blank.');
  if (!priceDate) notes.push('The price date at the top is blank or not a date: set it below.');

  const head = sheet.rows.find((r) => r.cells.some((c) => norm(c) === 'full model code'));
  if (!head) return { supplierName, priceDate, validUntil, lines: [], notes: [...notes, 'The column headings row is missing.'] };
  const col = new Map<string, number>();
  for (const c of QPL.columns) {
    const i = head.cells.findIndex((h) => norm(h) === norm(c.label));
    if (i >= 0) col.set(c.key, i);
    else if (c.required) notes.push(`The "${c.label}" column was not found.`);
  }
  const get = (cells: string[], key: string) => {
    const i = col.get(key);
    return i == null ? '' : (cells[i] ?? '').trim();
  };
  const example = Object.fromEntries(QPL.columns.map((c) => [c.key, String(c.example ?? '')]));
  const rows: QuickRow[] = [];
  for (const r of sheet.rows) {
    if (r.n <= head.n) continue;
    const values = Object.fromEntries(QPL.columns.map((c) => [c.key, get(r.cells, c.key)]));
    // The example row, left as it came (typing over any cell makes it a real line).
    if (QPL.columns.every((c) => norm(values[c.key] ?? '') === norm(example[c.key] ?? '') || (c.key === 'price' && formNumber(values.price ?? '') === Number(example.price)))) continue;
    rows.push({ where: `Row ${r.n}`, values });
  }
  const read = parseQuickRows(rows);
  const lines = read.lines;
  notes.push(...read.notes);
  if (!lines.length) notes.push('No filled-in rows under the headings.');
  return { supplierName, priceDate, validUntil, lines, notes };
}

/** One row of prices, from the Excel template or typed in the app: values by column key (quick-price-list.json). */
export interface QuickRow {
  where: string;
  values: Record<string, string>;
}

export const QUICK_COLUMNS = QPL.columns;
export const QUICK_LISTS = QPL.lists as Record<string, string[]>;

/** Reads rows of prices (blank rows skipped); rows with something missing are left out with a note naming them. */
export function parseQuickRows(rows: QuickRow[]): { lines: QuickLine[]; notes: string[] } {
  const notes: string[] = [];
  const lines: QuickLine[] = [];
  for (const { where, values } of rows) {
    const get = (k: string) => (values[k] ?? '').trim();
    const brand = get('brand');
    const model = get('model');
    const rawPrice = get('price');
    const remarks = get('remarks').replace(/^example\s*[–—-]\s*type over this row$/i, '');
    if (!brand && !model && !rawPrice) continue;
    const category = quickType(get('type'));
    const price = formNumber(rawPrice);
    const stock = quickStock(get('stock'));
    const minRaw = formNumber(get('minQty'));
    const problems: string[] = [];
    if (!category) problems.push('pick its Type');
    if (!brand || !model) problems.push('type the brand and the full model code');
    if (price == null || !Number.isFinite(price) || price <= 0) problems.push('type the price in pesos');
    if (!stock) problems.push('pick its Stock from the list');
    if (problems.length) {
      notes.push(`${where} (${[brand, model].filter(Boolean).join(' ') || 'no name'}) left out: ${problems.join(', ')}.`);
      continue;
    }
    lines.push({
      where,
      category: category!,
      brand,
      model,
      size: get('size'),
      price: price!,
      listPrice: /^list|retail/.test(norm(get('priceType'))),
      vatIncluded: quickVat(get('vat')),
      stock: stock!,
      minQty: minRaw != null && Number.isFinite(minRaw) && minRaw >= 1 ? Math.round(minRaw) : null,
      remarks,
    });
  }
  const list = lines.filter((l) => l.listPrice).length;
  if (list) notes.push(`${list} line${list === 1 ? ' is a list / retail price' : 's are list / retail prices'}, not the installer price. Quotes use the price as saved.`);
  const noVat = lines.filter((l) => l.vatIncluded == null).length;
  if (noVat) notes.push(`${noVat} line${noVat === 1 ? ' does' : 's do'} not say whether VAT is included: pick it below.`);
  return { lines, notes };
}
