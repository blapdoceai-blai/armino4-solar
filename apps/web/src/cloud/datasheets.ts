/**
 * Datasheet reader (migration 50, 2026-12-04). A supplier's new panel, inverter or battery comes with a
 * datasheet; the read-datasheet function reads it with Claude and saves the specs UNVERIFIED. The ARMINO4
 * team or the supplier then checks them side by side with the PDF here and marks them checked.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  autoCheckBlockers as autoBlockers,
  emptyReading,
  readingCanBeVerified,
  readingPassesAutoCheck,
  specFromReading,
  type DatasheetItemType,
  type DatasheetReading,
  type SpecFromReading,
  type SpecProblem,
} from '@armino4/solar-engine';
import { SUPPLIER_FILES_BUCKET, uploadCheckedDatasheet } from './suppliers';

export type SpecsReview = 'none' | 'unverified' | 'checked';

export interface Evidence {
  field: string;
  page: number | null;
  printed: string;
}

export interface ReviewItem {
  id: string;
  type: DatasheetItemType;
  brand: string;
  model: string;
  status: 'approved' | 'pending' | 'rejected';
  /** The supplier that added it, the one the team picked, or else the suppliers with a price for it. */
  supplierName: string | null;
  /** The supplier the team picked (migration 53). */
  sourceSupplier: string | null;
  datasheetPath: string | null;
  specsReview: SpecsReview;
  /** What the review form shows: the last reading, or one rebuilt from the saved specs. */
  reading: DatasheetReading;
  problems: SpecProblem[];
  specsSource: string | null;
  /** Who checked: the ARMINO4 team, the supplier (waits for the team), or the automatic check (migration 59). */
  checkedAs: 'armino4' | 'supplier' | 'auto' | null;
  checkedAt: string | null;
  lastReadAt: string | null;
  lastReadStatus: 'done' | 'failed' | null;
  lastReadError: string | null;
  /** Page and printed text per reading field, from the last automatic read. */
  evidence: Record<string, Evidence>;
}

/**
 * Name for the review list: brand once, without the old "(specs unverified)" tag that some hand-typed
 * catalog models carry (the Specs column shows that). 'Deye', 'Deye SUN-8K-SG02LP1 (specs unverified)' -> 'Deye SUN-8K-SG02LP1'.
 */
export function productName(brand: string, model: string): string {
  const m = model.replace(/\s*\(specs unverified\)\s*$/i, '').trim();
  const b = brand.trim();
  return b && m.toLowerCase().startsWith(b.toLowerCase()) ? m : `${b} ${m}`.trim();
}

const snakeToCamel = (f: string) => f.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** A reading rebuilt from saved engine specs (products typed in before this screen existed). */
export function readingFromSpecs(type: DatasheetItemType, s: Record<string, unknown>): DatasheetReading {
  const n = (k: string) => (typeof s[k] === 'number' ? (s[k] as number) : null);
  const r = emptyReading(type) as unknown as Record<string, unknown>;
  for (const k of Object.keys(r)) if (n(k) != null) r[k] = n(k);
  if (type === 'inverter') {
    const range = s.mpptRangeV as [number, number] | undefined;
    const bat = s.batteryVoltageRangeV as [number, number] | undefined;
    Object.assign(r, {
      phase: s.phase ?? null,
      batteryType: s.batteryClass ?? (s.phase ? 'none' : null),
      mpptMinV: range?.[0] ?? null,
      mpptMaxV: range?.[1] ?? null,
      batteryVoltageMinV: bat?.[0] ?? null,
      batteryVoltageMaxV: bat?.[1] ?? null,
      maxPvKw: n('maxPvKwp'),
      mppts: Array.isArray(s.mppts) ? s.mppts : null,
    });
  }
  if (type === 'battery') Object.assign(r, { ip: s.ip ?? null, inverterBrandsListed: Array.isArray(s.inverterBrandsListed) ? s.inverterBrandsListed : null });
  return r as unknown as DatasheetReading;
}

export async function reviewQueue(db: SupabaseClient): Promise<ReviewItem[]> {
  const { data, error } = await db.rpc('datasheet_review_queue');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => {
    const type = r.type as DatasheetItemType;
    const specs = (r.specs as Record<string, unknown> | null) ?? {};
    const reading = (r.specs_reading as DatasheetReading | null) ?? (Object.keys(specs).length ? readingFromSpecs(type, specs) : emptyReading(type));
    const ex = r.last_extraction as { evidence?: Evidence[] } | null;
    const evidence: Record<string, Evidence> = {};
    for (const e of ex?.evidence ?? []) evidence[snakeToCamel(e.field)] ??= e;
    return {
      id: r.id as string,
      type,
      brand: String(r.brand ?? ''),
      model: String(r.model ?? ''),
      status: r.status as ReviewItem['status'],
      supplierName: (r.supplier_name as string | null) ?? null,
      sourceSupplier: (r.source_supplier as string | null) ?? null,
      datasheetPath: (r.datasheet_path as string | null) ?? null,
      specsReview: (r.specs_review as SpecsReview) ?? 'none',
      reading,
      problems: (r.specs_problems as SpecProblem[] | null) ?? [],
      specsSource: (r.specs_source as string | null) ?? null,
      checkedAs: (r.specs_checked_as as ReviewItem['checkedAs']) ?? null,
      checkedAt: (r.specs_checked_at as string | null) ?? null,
      lastReadAt: (r.last_read_at as string | null) ?? null,
      lastReadStatus: (r.last_read_status as ReviewItem['lastReadStatus']) ?? null,
      lastReadError: (r.last_read_error as string | null) ?? null,
      evidence,
    };
  });
}

/**
 * One model from a series datasheet (migration 54). created = new product, read = already listed and not
 * checked, kept = already listed with checked specs (values kept), other = listed by someone else (left alone).
 */
export interface SeriesModel {
  id: string;
  model: string;
  action: 'created' | 'read' | 'kept' | 'other';
}

export interface ReadResult {
  error: string | null;
  /** Every value passed the automatic check: ready for designs, nobody needs to mark it (migration 59). */
  autoChecked: boolean;
  /** Set when the product was a series name and was split into one product per model. */
  series: SeriesModel[] | null;
}

/** Reads the product's datasheet with Claude (about a minute). */
export async function readDatasheetFull(db: SupabaseClient, itemId: string): Promise<ReadResult> {
  const { data, error } = await db.functions.invoke('read-datasheet', { body: { item_id: itemId } });
  if (!error) {
    const series = Array.isArray(data?.series) ? (data.series as SeriesModel[]) : null;
    const err = typeof data?.series_error === 'string' ? `Read, but the models could not be added one by one: ${data.series_error}` : null;
    return { error: err, series: series && series.length ? series : null, autoChecked: data?.auto_checked === true };
  }
  try {
    const body = await (error as { context?: Response }).context?.json();
    if (body?.error) return { error: body.error as string, series: null, autoChecked: false };
  } catch {
    /* keep the generic message */
  }
  return {
    error:
      error.message.includes('Failed to send') || error.message.includes('non-2xx')
        ? 'The datasheet reader is not available yet. Type the values in.'
        : error.message,
    series: null,
    autoChecked: false,
  };
}

/** Reads the product's datasheet with Claude (about a minute). Returns the error text, or null when done. */
export async function readDatasheet(db: SupabaseClient, itemId: string): Promise<string | null> {
  return (await readDatasheetFull(db, itemId)).error;
}

/** The models from a series sheet that still need their own read. */
export const seriesToRead = (series: SeriesModel[]) => series.filter((m) => m.action === 'created' || m.action === 'read');

/** "5 models on this datasheet: 3 added, 2 already in the list (checked values kept)." */
export function seriesSummary(series: SeriesModel[]): string {
  const n = (a: SeriesModel['action']) => series.filter((m) => m.action === a).length;
  const parts = [
    n('created') && `${n('created')} added`,
    n('read') && `${n('read')} already in the list, read again`,
    n('kept') && `${n('kept')} already in the list (checked values kept)`,
    n('other') && `${n('other')} listed by someone else (left alone)`,
  ].filter(Boolean);
  if (series.length === 1) {
    const m = series[0]!;
    const what = {
      created: 'added',
      read: 'already in the list, read again',
      kept: 'already in the list (checked values kept)',
      other: 'already in the list from someone else (left alone)',
    }[m.action];
    return `This datasheet is for ${m.model}: ${what}.`;
  }
  return `This datasheet covers ${series.length} models, so each is now its own product: ${parts.join(', ')}.`;
}

/**
 * Reads each model of a split series from its own column, a few at a time (each read is its own request,
 * about a minute). Returns the models whose read failed and how many were checked automatically.
 */
export async function readSeries(
  db: SupabaseClient,
  series: SeriesModel[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ failed: { model: string; error: string }[]; autoChecked: number; total: number }> {
  const todo = seriesToRead(series);
  const failed: { model: string; error: string }[] = [];
  let autoChecked = 0;
  let next = 0;
  let done = 0;
  onProgress?.(0, todo.length);
  const worker = async () => {
    while (next < todo.length) {
      const m = todo[next++]!;
      const r = await readDatasheetFull(db, m.id).catch((e: Error) => ({ error: e.message, series: null, autoChecked: false }));
      if (r.error) failed.push({ model: m.model, error: r.error });
      if (r.autoChecked) autoChecked++;
      onProgress?.(++done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, worker));
  return { failed, autoChecked, total: todo.length };
}

/** "All 5 read: 4 checked automatically and ready, 1 waiting for the ARMINO4 team." */
export function seriesReadText(r: { failed: { model: string }[]; autoChecked: number; total: number }): string {
  const waiting = r.total - r.failed.length - r.autoChecked;
  const parts = [
    r.autoChecked && `${r.autoChecked} checked automatically and ready for designs`,
    waiting && `${waiting} waiting for the ARMINO4 team`,
    r.failed.length && `${r.failed.length} could not be read (${r.failed.map((f) => f.model).join(', ')})`,
  ].filter(Boolean);
  return parts.length ? `Read: ${parts.join(', ')}.` : 'Nothing new to read.';
}

/**
 * Reader notes that mean a value may be wrong (another model's column, the wrong file). Older reads didn't
 * carry the hold flag, so these are also found by their wording.
 */
function readerHolds(item: Pick<ReviewItem, 'problems'>): SpecProblem[] {
  return item.problems.filter(
    (p) =>
      (p.field === 'model' || p.field === 'notes' || p.field === 'file') &&
      (p.hold || p.level !== 'check' || /doesn't list|doesn't look like/.test(p.message)),
  );
}

/** What keeps a product's values from being checked automatically (empty = they pass every rule). */
export function autoCheckBlockers(item: Pick<ReviewItem, 'type' | 'brand' | 'model' | 'reading' | 'problems'>, reading: DatasheetReading = item.reading): SpecProblem[] {
  const built = checkReading(item, reading);
  const holds = readerHolds(item);
  if (!built.spec && !built.problems.some((p) => p.level === 'missing')) return [...holds, { field: 'specs', level: 'missing', message: 'No values yet.' }];
  return autoBlockers(built, holds);
}

/**
 * The ARMINO4 team runs the automatic check on a product read earlier. True when it passed and is now
 * checked automatically; false when something needs a person.
 */
export async function autoCheckItem(db: SupabaseClient, item: ReviewItem): Promise<boolean> {
  const built = checkReading(item, item.reading);
  const notes = item.problems.filter((p) => p.field === 'model' || p.field === 'notes');
  if (!readingPassesAutoCheck(built, readerHolds(item))) return false;
  const { error } = await db.rpc('auto_check_datasheet_specs', { p_item: item.id, p_reading: item.reading, p_specs: built.spec, p_problems: [...notes, ...built.problems] });
  if (error) throw new Error(error.message);
  return true;
}

/** The engine spec and problems for what is in the form now. */
export function checkReading(item: Pick<ReviewItem, 'type' | 'brand' | 'model'>, reading: DatasheetReading): SpecFromReading<Record<string, unknown>> {
  return specFromReading(item.type, reading, { id: 'pending', brand: item.brand, model: item.model }) as unknown as SpecFromReading<Record<string, unknown>>;
}

export async function saveSpecs(db: SupabaseClient, item: ReviewItem, reading: DatasheetReading, checked: boolean): Promise<void> {
  const built = checkReading(item, reading);
  if (!built.spec) throw new Error(built.problems.find((p) => p.level === 'missing')?.message ?? 'Fill in the values marked in red.');
  if (checked && !readingCanBeVerified(built)) throw new Error('Fix the values marked in red before marking the specs checked.');
  const { error } = await db.rpc('save_datasheet_specs', { p_item: item.id, p_reading: reading, p_specs: built.spec, p_problems: built.problems, p_checked: checked });
  if (error) throw new Error(error.message);
}

/** The ARMINO4 team's own folder in supplier-files (migration 51). */
export const TEAM_FOLDER = 'armino4';

/**
 * Uploads a new datasheet for a product (wrong file, newer version, or none yet). `folder` is the
 * supplier's id for its own products, or TEAM_FOLDER for the ARMINO4 team.
 */
export async function replaceDatasheet(
  db: SupabaseClient,
  folder: string,
  item: { id: string; brand: string; model: string },
  file: File,
  allowSameFile = false,
): Promise<void> {
  const itemId = item.id;
  const path = await uploadCheckedDatasheet(db, folder, file, { brand: item.brand, model: item.model, except: item.id }, allowSameFile);
  const { error } = await db.rpc('replace_product_datasheet', { p_item: itemId, p_datasheet_path: path });
  if (error) {
    await db.storage.from(SUPPLIER_FILES_BUCKET).remove([path]);
    throw new Error(error.message);
  }
}

/** What the reader made of a datasheet sent on its own (migration 58). */
export interface IntakeResult {
  status: 'added' | 'held' | 'failed';
  /** Why it was held or failed. */
  reason: string | null;
  type: string | null;
  brand: string | null;
  models: string[];
  /** One per model: created, read (listed, not checked), kept (checked values kept), other (someone else's). */
  products: SeriesModel[];
  /** The file is a supplier price list, not a datasheet: offer to read its prices instead. */
  priceList: boolean;
  /** The supplier printed on the price list ('' if none). */
  supplierName: string;
  /** Where the file is in supplier-files. */
  path: string | null;
}

/** A held file the reader says is a price list (also older holds whose reason says so). */
export const isPriceListHold = (h: { reason: string | null; sheetProduct?: string | null }) =>
  /\bprice ?list\b/i.test(h.reason ?? '') && (h.sheetProduct ?? 'other') === 'other';

/**
 * Only the file: uploads the datasheet and lets the reader work out the kind of product, the brand and every
 * model on it, adding one product per model (migration 58). `folder` is TEAM_FOLDER for the ARMINO4 team (with
 * the supplier it comes from) or the supplier's own id. A sheet the reader is not sure about is held, not guessed.
 */
export async function intakeDatasheet(
  db: SupabaseClient,
  folder: string,
  file: File,
  opts: { supplierId?: string | null; note?: string },
  allowSameFile = false,
): Promise<IntakeResult> {
  const path = await uploadCheckedDatasheet(db, folder, file, { brand: '', model: '' }, allowSameFile);
  return sendIntake(db, path, opts, true);
}

/** Reads an uploaded datasheet again (a held one). */
export async function retryIntake(db: SupabaseClient, path: string, supplierId: string | null): Promise<IntakeResult> {
  return sendIntake(db, path, { supplierId }, false);
}

async function sendIntake(db: SupabaseClient, path: string, opts: { supplierId?: string | null; note?: string }, removeOnError: boolean): Promise<IntakeResult> {
  const { data, error } = await db.functions.invoke('read-datasheet', {
    body: { datasheet_path: path, supplier_id: opts.supplierId ?? null, note: opts.note?.trim() || null },
  });
  if (!error && data?.intake) {
    const i = data.intake as Record<string, unknown>;
    return {
      status: i.status as IntakeResult['status'],
      reason: (i.reason as string) ?? null,
      type: (i.type as string) ?? null,
      brand: (i.brand as string) ?? null,
      models: Array.isArray(i.models) ? (i.models as string[]) : [],
      products: Array.isArray(i.products) ? (i.products as SeriesModel[]) : [],
      priceList: i.price_list === true || (i.status === 'held' && isPriceListHold({ reason: (i.reason as string) ?? null, sheetProduct: (i.type as string) ?? null })),
      supplierName: typeof i.supplier_name === 'string' ? i.supplier_name : '',
      path,
    };
  }
  // Nothing was recorded: the upload is not kept.
  if (removeOnError) await db.storage.from(SUPPLIER_FILES_BUCKET).remove([path]);
  let msg = error?.message ?? 'The datasheet reader did not answer';
  try {
    const body = await (error as { context?: Response } | null)?.context?.json();
    if (body?.error) msg = body.error as string;
  } catch {
    if (msg.includes('Failed to send') || msg.includes('non-2xx')) msg = 'The datasheet reader is not available right now. Try again later.';
  }
  throw new Error(msg);
}

/** A datasheet the reader could not place, waiting for a person (the team sees all, a supplier its own). */
export interface HeldIntake {
  id: string;
  datasheetPath: string;
  supplierId: string | null;
  supplierName: string | null;
  sheetProduct: string | null;
  brand: string | null;
  models: string[];
  reason: string | null;
  createdAt: string;
}

export async function heldIntakes(db: SupabaseClient): Promise<HeldIntake[]> {
  const { data, error } = await db.rpc('held_datasheet_intakes');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    datasheetPath: r.datasheet_path as string,
    supplierId: (r.supplier_id as string) ?? null,
    supplierName: (r.supplier_name as string) ?? null,
    sheetProduct: (r.sheet_product as string) ?? null,
    brand: (r.brand as string) ?? null,
    models: Array.isArray(r.models) ? (r.models as string[]) : [],
    reason: (r.reason as string) ?? null,
    createdAt: r.created_at as string,
  }));
}

/** Clears a held datasheet from the list (after reading it again, or when it was the wrong file). */
export async function dismissIntake(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.rpc('dismiss_datasheet_intake', { p_id: id });
  if (error) throw new Error(error.message);
}

/** The ARMINO4 team removes a product added by mistake (migration 57): it leaves every list. */
export async function teamRemoveProduct(db: SupabaseClient, itemId: string): Promise<void> {
  const { error } = await db.rpc('team_remove_product', { p_item: itemId });
  if (error) throw new Error(error.message);
}

/**
 * The last read found the file is for another kind of product (or not a datasheet). Older reads said so on
 * the 'model' field.
 */
export function wrongFile(problems: SpecProblem[]): SpecProblem | null {
  return problems.find((p) => p.level === 'error' && (p.field === 'file' || (p.field === 'model' && /doesn't look like/.test(p.message)))) ?? null;
}

/** The ARMINO4 team sets (or clears) which supplier a product comes from. */
export async function setProductSupplier(db: SupabaseClient, itemId: string, supplierId: string | null): Promise<void> {
  const { error } = await db.rpc('team_set_product_supplier', { p_item: itemId, p_supplier: supplierId });
  if (error) throw new Error(error.message);
}
