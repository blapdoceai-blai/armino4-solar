// Pure logic for read-datasheet: what Claude read -> engine reading, spec and the problems a reviewer
// should look at. No I/O here (tested in logic_test.ts).

// Generated bundle of packages/solar-engine (npm run bundle:edge -w @armino4/solar-engine).
import * as engineJs from '../_shared/solar-engine.js';
import { toReading, toReadingField, type DatasheetExtraction, type DatasheetIdentity, type PriceListExtraction, type ReaderNote } from '../../../packages/datasheet-reader/src/schema.ts';
import type { DatasheetItemType, DatasheetReading, SpecFromReading, SpecIdentity, SpecProblem } from '../../../packages/solar-engine/src/datasheet-reading.ts';

interface EngineApi {
  specFromReading(type: DatasheetItemType, r: DatasheetReading, who: SpecIdentity): SpecFromReading<Record<string, unknown>>;
}
export const engine = engineJs as unknown as EngineApi;

export const ITEM_TYPES: DatasheetItemType[] = ['panel', 'inverter', 'battery'];

export interface ReadOutcome {
  reading: DatasheetReading;
  /** Null when a required value is missing or the file isn't a datasheet for this product. */
  spec: Record<string, unknown> | null;
  problems: SpecProblem[];
  /**
   * The automatic check (Billy 2026-12-04): nothing missing, nothing impossible, no note that a value may be
   * wrong and the exact model on the sheet. True = ready for designs without anyone marking it checked.
   */
  autoOk: boolean;
}

const KIND_NAME: Record<string, string> = { panel: 'a panel', inverter: 'an inverter', battery: 'a battery' };

/** The uploaded file is for another kind of product (e.g. a battery sheet on an inverter): field 'file', level error. */
export function wrongFileProblem(type: DatasheetItemType, sheet: string | undefined): SpecProblem {
  const is = sheet && sheet !== type && KIND_NAME[sheet] ? `This file is ${KIND_NAME[sheet]} datasheet, not ${KIND_NAME[type]} datasheet.` : `This file is not ${KIND_NAME[type]} datasheet.`;
  return { field: 'file', level: 'error', message: `${is} Upload the right file for this product, or remove the product if it was added by mistake.` };
}

/**
 * Turns Claude's extraction into what the database stores. The spec's id, brand, model and brand
 * flags are placeholders here: the database puts the catalog's own on (catalog_spec, migration 50).
 */
export function readOutcome(type: DatasheetItemType, product: { brand: string; model: string }, x: DatasheetExtraction): ReadOutcome {
  const reading = toReading(type, x);
  const built = engine.specFromReading(type, reading, { id: 'pending', brand: product.brand, model: product.model });
  const problems: SpecProblem[] = [];
  if (!x.is_datasheet_for_this_type) problems.push(wrongFileProblem(type, x.sheet_product));
  else if (!x.model_matches)
    problems.push({
      field: 'model',
      level: 'check',
      hold: true,
      message: `The sheet doesn't list ${product.model} exactly${x.model_on_sheet ? ` (closest: ${x.model_on_sheet})` : ''}. Check the values are for this model.`,
    });
  if (x.column_used) problems.push({ field: 'model', level: 'check', message: `Values read from: ${x.column_used}.` });
  for (const n of (x.notes ?? []) as ReaderNote[]) {
    const text = (typeof n === 'string' ? n : n.text ?? '').trim();
    if (!text) continue;
    const p: SpecProblem = { field: 'notes', level: 'check', message: text.slice(0, 300) };
    if (typeof n !== 'string' && n.field && n.field !== 'none' && Number.isFinite(n.suggested_value) && n.suggested_value !== 0)
      p.suggest = { field: toReadingField(n.field), value: n.suggested_value };
    problems.push(p);
  }
  problems.push(...built.problems);
  const spec = x.is_datasheet_for_this_type ? built.spec : null;
  return { reading, spec, problems, autoOk: spec != null && !problems.some((p) => p.level !== 'check' || p.hold) };
}

/** Same as catalog_model_key() in migration 54: model code without brand, spaces, punctuation, "(specs unverified)" or a trailing "12 kW". */
export function modelKey(brand: string, model: string): string {
  const b = brand.toLowerCase().replace(/[^a-z0-9]/g, '');
  let k = model
    .toLowerCase()
    .replace(/\s*\(specs unverified\)\s*$/, '')
    .replace(/\s+\d+(\.\d+)?\s*k?w$/, '')
    .replace(/[^a-z0-9]/g, '');
  if (b && k.startsWith(b) && k.length > b.length) k = k.slice(b.length);
  return k;
}

/** At most this many products from one series sheet. */
export const MAX_SERIES_MODELS = 12;

/**
 * When the product asked about is a series name ("SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3") and the sheet has a
 * column per model, the models to add as their own products. Null for a one-model read.
 */
export function seriesModels(product: { brand: string; model: string }, x: DatasheetExtraction): string[] | null {
  if (!x.is_datasheet_for_this_type || !x.asked_is_series) return null;
  const asked = modelKey(product.brand, product.model);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of x.models_on_sheet ?? []) {
    const m = raw.replace(/\s+/g, ' ').trim();
    const k = modelKey(product.brand, m);
    if (m.length < 3 || m.length > 120 || k.length < 3 || seen.has(k)) continue;
    if (k === asked) return null; // the asked model is one of the columns: an ordinary read
    seen.add(k);
    out.push(m);
  }
  return out.length >= 2 && out.length <= MAX_SERIES_MODELS ? out : null;
}

/** What to do with a file sent without type, brand or model (datasheet intake, migration 58). */
export type IntakeDecision =
  | { hold: false; type: DatasheetItemType; brand: string; models: string[]; types: DatasheetItemType[] }
  | { hold: true; reason: string; priceList?: { supplier: string } };

/** Start of the held reason for a price list; the app looks for "price list" to offer "Read its prices". */
export const PRICE_LIST_REASON = 'This is a price list, not a datasheet.';

/** At most `max` characters, cut after the last whole sentence (never mid-word, as "listed onl"). */
export function shortReason(text: string, max = 500): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (end > max / 3) return cut.slice(0, end + 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 0 ? space : cut.length)}…`;
}

/**
 * Add the models only when the reader is sure what the sheet is, the brand and the model codes; otherwise hold
 * the file for the ARMINO4 team instead of guessing. Each model keeps its own kind (an inverter and its battery
 * on one sheet); models that are neither a panel, inverter nor battery are left out.
 */
export function intakeDecision(x: DatasheetIdentity): IntakeDecision {
  const notes = (x.notes ?? []).map((n) => n.trim()).filter(Boolean).join(' ');
  const why = (r: string) => ({ hold: true as const, reason: shortReason(notes ? `${r} ${notes}` : r) });
  if (x.is_price_list) {
    const supplier = (x.price_list_supplier ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    return {
      hold: true,
      reason: shortReason(`${PRICE_LIST_REASON}${supplier ? ` It is from ${supplier}.` : ''} Press "Read its prices" to read its panel, inverter and battery prices for a supplier.`),
      priceList: { supplier },
    };
  }
  const brand = (x.brand ?? '').replace(/\s+/g, ' ').trim();
  const seen = new Set<string>();
  const models: string[] = [];
  const types: DatasheetItemType[] = [];
  for (const raw of x.models ?? []) {
    const m = (raw.code ?? '').replace(/\s+/g, ' ').trim();
    const t = ITEM_TYPES.includes(raw.product as DatasheetItemType) ? (raw.product as DatasheetItemType) : null;
    const k = modelKey(brand, m);
    if (!t || m.length < 3 || m.length > 120 || k.length < 3 || seen.has(k)) continue;
    seen.add(k);
    models.push(m);
    types.push(t);
  }
  if (x.sheet_product === 'other') return why('This is not a panel, inverter or battery datasheet.');
  if (brand.length < 2) return why('The brand is not printed clearly on the sheet.');
  if (!models.length) return why('No model code is printed clearly on the sheet.');
  if (models.length > MAX_SERIES_MODELS) return why(`The sheet lists ${models.length} models; add them a few at a time.`);
  if (!x.sure) return why('The reader was not sure what this sheet is.');
  // The main kind: the sheet's own, else the most common among the models.
  const count = (t: DatasheetItemType) => types.filter((y) => y === t).length;
  const main = ITEM_TYPES.includes(x.sheet_product as DatasheetItemType) && count(x.sheet_product as DatasheetItemType) > 0
    ? (x.sheet_product as DatasheetItemType)
    : [...ITEM_TYPES].sort((p, q) => count(q) - count(p))[0]!;
  return { hold: false, type: main, brand, models, types };
}

/** One priced line of a supplier price list, cleaned for matching and review (migration 60). */
export interface PriceLine {
  text: string;
  category: PriceListExtraction['lines'][number]['category'];
  brand: string;
  model: string;
  price: number;
  unit: string;
  /** true = includes 12% VAT, false = without VAT, null = the list doesn't say. */
  vatIncluded: boolean | null;
  minQty: number | null;
}

export const MAX_PRICE_LINES = 400;

/** Lines with a price, VAT from the line or else the list, the list's brand kept per line. */
export function priceLines(x: PriceListExtraction): PriceLine[] {
  const vat = (v: string) => (v === 'inclusive' ? true : v === 'exclusive' ? false : null);
  const clean = (t: string, n: number) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  return (x.lines ?? [])
    .filter((l) => Number.isFinite(l.price) && l.price > 0 && l.price <= 10_000_000)
    .slice(0, MAX_PRICE_LINES)
    .map((l) => ({
      text: clean(l.text || `${l.brand} ${l.model}`, 200),
      category: l.category,
      brand: clean(l.brand, 60),
      model: clean(l.model, 120),
      price: Math.round(l.price * 100) / 100,
      unit: clean(l.unit, 30),
      vatIncluded: vat(l.vat !== 'not_stated' ? l.vat : x.vat),
      minQty: Number.isInteger(l.min_qty) && l.min_qty > 1 ? l.min_qty : null,
    }));
}

/** The list's date when printed as a real past date (YYYY-MM-DD), else null (the supplier sets it). */
export function priceListDate(x: PriceListExtraction, today: string): string | null {
  const d = (x.price_date ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && d <= today ? d : null;
}
