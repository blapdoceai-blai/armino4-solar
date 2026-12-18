/**
 * Datasheet values typed by hand (Billy, 2026-12-15): like typing prices on the price list, a supplier or the
 * ARMINO4 team types a panel's, inverter's or battery's datasheet values on the page instead of uploading a file
 * for the reader. Same columns and the same checks as the ARMINO4 supplier price form (readFormLine): missing,
 * impossible and swapped values are shown before anything is saved. The datasheet file is optional; without it the
 * values stay flagged "not checked" for designs until the file follows (migration 91, add_product_typed_specs).
 */
import { specFromReading, type DatasheetItemType } from '@armino4/solar-engine';
import type { SupabaseClient } from '@supabase/supabase-js';
import FORM from './supplier-form.json';
import { blockingProblems, formColumns, readFormLine, type FormLine } from './supplierForm';
import { SUPPLIER_FILES_BUCKET, uploadCheckedDatasheet } from './suppliers';

export type TypedKind = DatasheetItemType;

/** One box on the page. */
export interface TypedField {
  key: string;
  label: string;
  unit?: string;
  required: boolean;
  /** Choices for a drop-down (grid phase, inverter type, PH warranty). */
  options?: string[];
  example?: string;
  help?: string;
  /** Number keyboard on phones. */
  numeric: boolean;
}

const LISTS = FORM.lists as Record<string, string[]>;
type Col = { key: string; label: string; unit?: string; kind: string; required: boolean; list?: string; example?: string | number; help?: string };

/** The boxes for one kind of product: brand, model, every datasheet value, then PH warranty and remarks. */
export function typedFields(kind: TypedKind): TypedField[] {
  return (formColumns(kind, false) as Col[]).map((c) => ({
    key: c.key,
    label: c.label,
    unit: c.unit,
    required: c.required,
    options: c.list ? LISTS[c.list] : undefined,
    example: c.example == null ? undefined : String(c.example),
    help: c.help,
    numeric: c.kind === 'number' || c.kind === 'integer',
  }));
}

/** The typed values read with the form's rules: the reading, its problems and the notes. */
export function readTyped(kind: TypedKind, values: Record<string, string>): FormLine {
  const get = (k: string) => (values[k] ?? '').trim();
  return readFormLine(kind, get, 'Typed values', formColumns(kind, false), false);
}

/** Red and missing values that stop the save ("check" notes don't). */
export const typedBlocking = (line: FormLine) => blockingProblems(line);

/**
 * Adds the product with its typed values in one save. `team`: shared product for the picked supplier (approved;
 * `checked` marks the values checked when none is red). Otherwise the signed-in supplier's product, waiting for the
 * ARMINO4 team. An optional datasheet file goes in the team's or the supplier's folder.
 */
export async function addTypedDatasheetProduct(
  db: SupabaseClient,
  a: { team: boolean; folder: string; supplierId: string | null; line: FormLine; file: File | null; note: string; checked: boolean; allowSameFile?: boolean },
): Promise<string> {
  const { line } = a;
  const bad = typedBlocking(line);
  if (bad.length) throw new Error(bad[0]!.message);
  const built = specFromReading(line.category, line.reading, { id: 'pending', brand: line.brand, model: line.model });
  if (!built.spec) throw new Error('Some datasheet values are missing.');
  const path = a.file ? await uploadCheckedDatasheet(db, a.folder, a.file, { brand: line.brand, model: line.model }, !!a.allowSameFile) : null;
  const note = [a.note.trim(), line.productNote].filter(Boolean).join('; ').slice(0, 300);
  const { data, error } = await db.rpc('add_product_typed_specs', {
    p_type: line.category,
    p_brand: line.brand,
    p_model: line.model,
    p_reading: line.reading,
    p_specs: built.spec,
    p_problems: line.problems,
    p_datasheet_path: path,
    p_supplier: a.team ? a.supplierId : null,
    p_note: note || null,
    p_as_team: a.team,
    p_checked: a.team && a.checked,
  });
  if (error) {
    if (path) await db.storage.from(SUPPLIER_FILES_BUCKET).remove([path]);
    throw new Error(error.message);
  }
  return data as string;
}

// ---------------------------------------------------------------- a product already in the list (migration 92)

const str = (v: unknown) => (v == null || v === '' ? '' : Array.isArray(v) ? v.join('; ') : String(v));
const LV = 'Hybrid – 48 V battery (LV)';
const HV = 'Hybrid – high-voltage battery (HV)';
const GRID = 'Grid-tie (no battery)';

/**
 * The form's boxes filled from what the product already has: the last reading where there is one, else its
 * design specs (built-in products typed in before the reader existed have only specs).
 */
export function valuesFromSpecs(kind: TypedKind, specs: Record<string, unknown> | null, reading: Record<string, unknown> | null): Record<string, string> {
  const s = specs ?? {};
  const r = reading ?? {};
  const pick = (rk: string, sv: unknown) => str(r[rk] ?? sv);
  const v: Record<string, string> = {};
  if (kind === 'panel') {
    for (const k of ['watts', 'vocV', 'vmpV', 'iscA', 'impA', 'tempCoeffVocPct', 'tempCoeffPmaxPct', 'maxSeriesFuseA', 'lengthMm', 'widthMm', 'productWarrantyYears', 'performanceWarrantyYears'])
      v[k] = pick(k, s[k]);
    v.maxSystemVoltageV = str(r.maxSystemVoltageV);
  } else if (kind === 'inverter') {
    const phase = (r.phase ?? s.phase) as string | undefined;
    v.phase = phase === 'single' ? 'Single-phase' : phase === 'three' ? 'Three-phase' : '';
    const bt = (r.batteryType ?? (s.batteryClass ? s.batteryClass : s.phase ? 'none' : null)) as string | null;
    v.batteryType = bt === 'LV' ? LV : bt === 'HV' ? HV : bt === 'none' ? GRID : '';
    const range = (s.batteryVoltageRangeV as number[] | undefined) ?? [];
    v.batteryVoltageMinV = pick('batteryVoltageMinV', range[0]);
    v.batteryVoltageMaxV = pick('batteryVoltageMaxV', range[1]);
    v.maxBatteryCurrentA = pick('maxBatteryCurrentA', s.maxBatteryCurrentA);
    v.acKw = pick('acKw', s.acKw);
    const mpptRange = (s.mpptRangeV as number[] | undefined) ?? [];
    v.mpptMinV = pick('mpptMinV', mpptRange[0]);
    v.mpptMaxV = pick('mpptMaxV', mpptRange[1]);
    v.maxDcV = pick('maxDcV', s.maxDcV);
    v.maxPvKw = pick('maxPvKw', s.maxPvKwp);
    for (const k of ['maxAcOutputA', 'maxAcInputA', 'acPassThroughA']) v[k] = pick(k, s[k]);
    v.productWarrantyYears = str(s.warrantyYears);
    type T = { inputs?: number | null; maxInputCurrentA?: number | null; maxIscA?: number | null };
    const trackers = ((r.mppts as T[] | null) ?? (s.mppts as T[] | undefined) ?? null) as T[] | null;
    if (trackers && trackers.length) {
      v.mpptCount = String(trackers.length);
      v.inputsPerMppt = trackers.map((t) => str(t.inputs)).join('/');
      v.maxInputCurrentPerMpptA = trackers.map((t) => str(t.maxInputCurrentA)).join('/');
      v.maxIscPerMpptA = trackers.map((t) => str(t.maxIscA)).join('/');
    } else {
      v.mpptCount = pick('mpptCount', s.mpptCount);
      v.inputsPerMppt = pick('inputsPerMppt', s.inputsPerMppt);
      v.maxInputCurrentPerMpptA = pick('maxInputCurrentPerMpptA', s.maxInputCurrentPerMpptA);
      v.maxIscPerMpptA = pick('maxIscPerMpptA', s.maxIscPerMpptA);
    }
  } else {
    for (const k of ['nominalV', 'ah', 'kwh', 'maxChargeA', 'maxDischargeA', 'ip', 'cycleLife', 'dodPct', 'warrantyYears', 'inverterBrandsListed']) v[k] = pick(k, s[k]);
  }
  for (const k of Object.keys(v)) if (!v[k]) delete v[k];
  return v;
}

export interface ProductSpecs {
  id: string;
  type: TypedKind;
  brand: string;
  model: string;
  status: string;
  datasheetPath: string | null;
  specs: Record<string, unknown> | null;
  reading: Record<string, unknown> | null;
}

/** ARMINO4 team: a listed product's current values (hidden ones too). */
export async function loadProductSpecs(db: SupabaseClient, itemId: string): Promise<ProductSpecs> {
  const { data, error } = await db.rpc('team_product_specs', { p_item: itemId });
  if (error) throw new Error(/team_product_specs/.test(error.message) ? 'Paste migration92_type_values_on_product.sql in Supabase first.' : error.message);
  const r = ((data ?? []) as Record<string, unknown>[])[0];
  if (!r) throw new Error('Product not found');
  const obj = (x: unknown) => (x && typeof x === 'object' && Object.keys(x).length ? (x as Record<string, unknown>) : null);
  return {
    id: r.id as string,
    type: r.type as TypedKind,
    brand: (r.brand as string) ?? '',
    model: ((r.model as string) ?? '').replace(/\s*\(specs unverified\)\s*$/, ''),
    status: (r.status as string) ?? 'approved',
    datasheetPath: (r.datasheet_path as string | null) ?? null,
    specs: obj(r.specs),
    reading: obj(r.reading),
  };
}

/** Values the form has no box for, kept from the old specs (GoodWe standby voltage, per-input current, …). */
const KEEP = ['standbyDcV', 'maxInputCurrentPerInputA', 'tempCoeffVmpPct', 'shortCircuitA'];

/** ARMINO4 team: saves typed values on a listed product; a product hidden for no datasheet is shown again. Returns its status. */
export async function saveTypedOnProduct(db: SupabaseClient, p: ProductSpecs, line: FormLine, checked: boolean): Promise<string> {
  const bad = typedBlocking(line);
  if (bad.length) throw new Error(bad[0]!.message);
  const built = specFromReading(p.type, line.reading, { id: 'x', brand: p.brand, model: p.model });
  if (!built.spec) throw new Error('Some datasheet values are missing.');
  const kept = Object.fromEntries(KEEP.filter((k) => p.specs?.[k] != null).map((k) => [k, p.specs![k]]));
  const { data, error } = await db.rpc('team_type_product_specs', {
    p_item: p.id,
    p_reading: line.reading,
    p_specs: { ...kept, ...built.spec },
    p_problems: line.problems,
    p_checked: checked,
  });
  if (error) throw new Error(/team_type_product_specs/.test(error.message) ? 'Paste migration92_type_values_on_product.sql in Supabase first.' : error.message);
  return data as string;
}
