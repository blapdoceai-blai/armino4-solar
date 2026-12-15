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
