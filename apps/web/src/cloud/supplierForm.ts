/**
 * ARMINO4 supplier price form (2026-12-08, Billy): an Excel form the installer gives a supplier to fill in for
 * panels, inverters and batteries, with the datasheet values the safety checks need and the price. When the
 * uploaded price list is this form, it is read here, cell by cell: no AI read, no guessing, every datasheet value
 * kept. Columns come from supplier-form.json, which also generates the .xlsx (scripts/supplier-form/).
 */
import {
  emptyReading,
  specFromReading,
  type BatteryReading,
  type DatasheetItemType,
  type DatasheetReading,
  type InverterReading,
  type PanelReading,
  type SpecProblem,
} from '@armino4/solar-engine';
import type { SupabaseClient } from '@supabase/supabase-js';
import FORM from './supplier-form.json';
import type { XlsxSheet } from './priceListUpload';
import { SUPPLIER_FILES_BUCKET, submitProduct, uploadCheckedDatasheet, type Stock } from './suppliers';

export const SUPPLIER_FORM_ID = FORM.formId;

type Column = { key: string; label: string; unit?: string; kind: string; required: boolean; list?: string; min?: number; max?: number };

/** One filled-in row of the form. */
export interface FormLine {
  /** Where it is, for messages: "Panels row 6". */
  where: string;
  category: DatasheetItemType;
  brand: string;
  model: string;
  price: number;
  /** null = not chosen. */
  vatIncluded: boolean | null;
  minQty: number | null;
  stock: Stock;
  /** The datasheet values as typed, in the reader's shape (the review screen and the specs check use it). */
  reading: DatasheetReading;
  /** Missing or impossible values, and values to double-check (engine rules, same as a datasheet read). */
  problems: SpecProblem[];
  /** The form had its datasheet columns taken out: a new model is added from its datasheet, not the form. */
  shortForm?: boolean;
  /** For the price note: warranty years, PH warranty support and contact, remarks. */
  priceNote: string;
  /** For the ARMINO4 team's product review: compatible batteries, PH warranty, remarks. */
  productNote: string;
}

export interface SupplierFormResult {
  formId: string;
  supplier: { name: string; address: string; contact: string; phone: string; email: string; notes: string };
  priceDate: string | null;
  validUntil: string | null;
  lines: FormLine[];
  /** Problems with the form itself (missing tabs, unreadable cells). */
  notes: string[];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
export const headerText = (c: Pick<Column, 'label' | 'unit' | 'required'>) => `${c.label}${c.unit ? ` (${c.unit})` : ''}${c.required ? ' *' : ''}`;

/** True when the workbook is the ARMINO4 supplier form (its ID is on the Instructions tab). */
export const isSupplierForm = (sheets: XlsxSheet[]) => sheets.some((s) => s.rows.some((r) => r.cells.some((c) => c.includes('ARMINO4-SPF-'))));

/** Excel date serial or typed date -> YYYY-MM-DD, or null. */
export function formDate(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) {
    const n = Number(t);
    if (n < 30000 || n > 80000) return null;
    return new Date(Math.round((n - 25569) * 86400_000)).toISOString().slice(0, 10);
  }
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2]!.padStart(2, '0')}-${iso[3]!.padStart(2, '0')}`;
  const dmy = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // PH style month/day/year as Excel shows it
  if (dmy) return `${dmy[3]}-${dmy[1]!.padStart(2, '0')}-${dmy[2]!.padStart(2, '0')}`;
  return null;
}

/** "6,500.00", "₱6500", "48.7 V" -> number; blank -> null; NaN when there is no number. */
export function formNumber(v: string): number | null {
  const t = v.replace(/[₱,\s]/g, '').replace(/^php/i, '');
  if (!t) return null;
  const m = t.match(/^[-+]?\d*\.?\d+(e[-+]?\d+)?/i);
  return m ? Number(m[0]) : NaN;
}

/** "2", "2/1/1", "36+18+18" -> numbers per MPPT. */
export function perMppt(v: string): number[] | null {
  const t = v.trim();
  if (!t) return null;
  const parts = t.split(/\s*[/+,;x]\s*|\s+/i).filter(Boolean).map((p) => formNumber(p));
  return parts.length && parts.every((p) => p != null && Number.isFinite(p) && p > 0) ? (parts as number[]) : [NaN];
}

const LISTS = FORM.lists as Record<string, string[]>;
const pick = (list: string, v: string) => {
  const n = norm(v);
  return n ? LISTS[list]!.find((x) => norm(x) === n || norm(x).startsWith(n)) ?? null : null;
};

/** Reads the supplier form. Throws only when it isn't the form. */
export function parseSupplierForm(sheets: XlsxSheet[]): SupplierFormResult {
  if (!isSupplierForm(sheets)) throw new Error('This is not the ARMINO4 supplier price form.');
  const notes: string[] = [];
  const byName = (name: string) => sheets.find((s) => norm(s.name) === norm(name));

  // Supplier tab: label in column A, value in column B.
  const sup = byName('Supplier');
  const field = (label: string) => {
    const row = sup?.rows.find((r) => norm(r.cells[0] ?? '') === norm(label));
    return (row?.cells[1] ?? '').trim();
  };
  const f = Object.fromEntries(FORM.supplierFields.map((x) => [x.key, field(x.label)])) as Record<string, string>;
  const priceDate = formDate(f.priceDate ?? '');
  const validUntil = formDate(f.validUntil ?? '');
  if (!sup) notes.push('The Supplier tab is missing: type the price date below.');
  else {
    if (!f.name) notes.push('The company name on the Supplier tab is blank.');
    if (!priceDate) notes.push('The price date on the Supplier tab is blank or not a date: set it below.');
  }

  const lines: FormLine[] = [];
  for (const def of FORM.sheets) {
    const type = def.type as DatasheetItemType;
    const sheet = byName(def.name);
    if (!sheet) {
      notes.push(`The ${def.name} tab is missing.`);
      continue;
    }
    const cols: Column[] = [...(def.columns as Column[]), ...(FORM.priceColumns as Column[])];
    const header = sheet.rows.find((r) => r.cells.some((c) => norm(c) === 'brand'));
    if (!header) {
      notes.push(`The ${def.name} tab has no header row.`);
      continue;
    }
    // Column position by header text (suppliers sometimes add or move columns).
    const at = new Map<string, number>();
    header.cells.forEach((h, i) => {
      const c = cols.find((x) => norm(headerText(x)) === norm(h) || norm(x.label) === norm(h));
      if (c && !at.has(c.key)) at.set(c.key, i);
    });
    const lost = cols.filter((c) => c.required && !at.has(c.key));
    // A short form (Billy, 9 Dec 2026): datasheet columns taken out, the values come from each model's datasheet.
    const PRICE_KEYS = new Set(['brand', 'model', ...(FORM.priceColumns as Column[]).map((c) => c.key)]);
    const lostPrice = lost.filter((c) => PRICE_KEYS.has(c.key)).map((c) => c.label);
    if (lostPrice.length) notes.push(`${def.name} tab: column${lostPrice.length > 1 ? 's' : ''} not found: ${lostPrice.join(', ')}.`);
    const shortForm = lost.length > lostPrice.length;
    if (shortForm)
      notes.push(`${def.name} tab has no datasheet columns: prices are read; a model not in the app yet is added from its datasheet (attach it on its row).`);

    for (const row of sheet.rows) {
      if (row.n <= header.n) continue;
      const get = (k: string) => (at.has(k) ? (row.cells[at.get(k)!] ?? '').trim() : '');
      if (/^example/i.test(row.cells[0] ?? '')) continue;
      const brand = get('brand');
      const model = get('model');
      if (!brand && !model) continue; // numbered but empty row
      const where = `${def.name} row ${row.n}`;
      const problems: SpecProblem[] = [];
      const num = (k: string): number | null => {
        const v = formNumber(get(k));
        if (v != null && Number.isNaN(v)) {
          problems.push({ field: k, level: 'error', message: `${cols.find((c) => c.key === k)?.label}: "${get(k)}" is not a number.` });
          return null;
        }
        return v;
      };

      let reading: DatasheetReading = emptyReading(type);
      if (type === 'panel') {
        const r: PanelReading = {
          watts: num('watts'), vocV: num('vocV'), vmpV: num('vmpV'), iscA: num('iscA'), impA: num('impA'),
          tempCoeffVocPct: num('tempCoeffVocPct'), tempCoeffPmaxPct: num('tempCoeffPmaxPct'), maxSeriesFuseA: num('maxSeriesFuseA'),
          lengthMm: num('lengthMm'), widthMm: num('widthMm'), maxSystemVoltageV: num('maxSystemVoltageV'), productWarrantyYears: num('productWarrantyYears'),
        };
        reading = r;
        // The Voc cold-temperature check needs the coefficient: blank is not allowed on the form.
        if (r.tempCoeffVocPct == null) problems.push({ field: 'tempCoeffVocPct', level: 'missing', message: 'Temp. coefficient of Voc is blank: the cold-morning string voltage check needs it.' });
      } else if (type === 'inverter') {
        const typ = pick('inverterType', get('batteryType'));
        const ph = pick('phase', get('phase'));
        const strings = perMppt(get('inputsPerMppt'));
        const cur = perMppt(get('maxInputCurrentPerMpptA'));
        const isc = perMppt(get('maxIscPerMpptA'));
        const count = num('mpptCount');
        for (const [k, v] of [['inputsPerMppt', strings], ['maxInputCurrentPerMpptA', cur], ['maxIscPerMpptA', isc]] as const)
          if (v?.some((x) => Number.isNaN(x))) problems.push({ field: k, level: 'error', message: `${cols.find((c) => c.key === k)?.label}: "${get(k)}" should be one number, or one per MPPT like 36/18/18.` });
        const lists = [strings, cur, isc].filter((v): v is number[] => !!v && !v.some(Number.isNaN));
        const split = lists.some((v) => v.length > 1);
        let mppts: InverterReading['mppts'] = null;
        if (split) {
          const n = count ?? Math.max(...lists.map((v) => v.length));
          const each = (v: number[] | null, i: number) => (v && !v.some(Number.isNaN) ? (v.length === 1 ? v[0]! : v[i] ?? null) : null);
          if (lists.some((v) => v.length > 1 && v.length !== n))
            problems.push({ field: 'mpptCount', level: 'error', message: `Per-MPPT values don't match ${n} MPPTs (one value per MPPT, MPPT 1 first).` });
          else mppts = Array.from({ length: n }, (_, i) => ({ inputs: each(strings, i), maxInputCurrentA: each(cur, i), maxIscA: each(isc, i) }));
        }
        const one = (v: number[] | null) => (v && v.length === 1 && !Number.isNaN(v[0]!) ? v[0]! : null);
        const r: InverterReading = {
          phase: ph === 'Three-phase' ? 'three' : ph === 'Single-phase' ? 'single' : null,
          acKw: num('acKw'),
          batteryType: typ ? (typ.includes('(LV)') ? 'LV' : typ.includes('(HV)') ? 'HV' : 'none') : null,
          batteryVoltageMinV: num('batteryVoltageMinV'), batteryVoltageMaxV: num('batteryVoltageMaxV'), maxBatteryCurrentA: num('maxBatteryCurrentA'),
          mpptCount: count, inputsPerMppt: mppts ? null : one(strings),
          mpptMinV: num('mpptMinV'), mpptMaxV: num('mpptMaxV'), maxDcV: num('maxDcV'),
          maxInputCurrentPerMpptA: mppts ? null : one(cur), maxIscPerMpptA: mppts ? null : one(isc), mppts,
          maxPvKw: num('maxPvKw'), maxAcOutputA: num('maxAcOutputA'), maxAcInputA: num('maxAcInputA'), acPassThroughA: num('acPassThroughA'),
        };
        reading = r;
        if (get('phase') && !ph) problems.push({ field: 'phase', level: 'error', message: `Grid phase "${get('phase')}": choose Single-phase or Three-phase.` });
        if (get('batteryType') && !typ) problems.push({ field: 'batteryType', level: 'error', message: `Inverter type "${get('batteryType')}": choose from the list.` });
        if (mppts && count != null && mppts.length !== count) problems.push({ field: 'mpptCount', level: 'error', message: `Number of MPPTs is ${count} but ${mppts.length} per-MPPT values were typed.` });
        if (r.batteryType && r.batteryType !== 'none' && !get('compatibleBatteries'))
          problems.push({ field: 'compatibleBatteries', level: 'check', message: 'No compatible batteries listed: designs will ask for the written compatibility record.' });
      } else {
        const brands = get('inverterBrandsListed')
          .split(/[;,/\n]+/)
          .map((b) => b.trim())
          .filter(Boolean);
        const r: BatteryReading = {
          nominalV: num('nominalV'), ah: num('ah'), kwh: num('kwh'), maxChargeA: num('maxChargeA'), maxDischargeA: num('maxDischargeA'),
          ip: get('ip') || null, cycleLife: num('cycleLife'), dodPct: num('dodPct'), warrantyYears: num('warrantyYears'),
          inverterBrandsListed: brands.length ? brands : null,
        };
        reading = r;
      }
      // Engine rules (missing values, swapped columns, odd values), the same as for a datasheet read. A short form
      // has no datasheet values to check: they are read from the datasheet when a new model is added.
      const built = specFromReading(type, reading, { id: 'form', brand, model });
      if (shortForm) problems.length = 0;
      else problems.push(...built.problems.filter((p) => !problems.some((q) => q.field === p.field && q.level === p.level)));
      if (!brand) problems.push({ field: 'brand', level: 'missing', message: 'Brand is blank.' });
      if (!model) problems.push({ field: 'model', level: 'missing', message: 'Model code is blank.' });

      const priceRaw = num('price');
      const vat = pick('yesNoVat', get('vat'));
      const stockName = pick('stock', get('stock'));
      const minQ = num('minQty');
      const ph = pick('phWarranty', get('phWarranty'));
      const warranty = type === 'battery' ? num('warrantyYears') : num('productWarrantyYears');
      const perf = type === 'panel' ? num('performanceWarrantyYears') : null;
      const contact = get('phServiceCenter');
      const remarks = get('remarks');
      const noteBits = [
        warranty ? `${warranty}-yr product warranty` : '',
        perf ? `${perf}-yr power warranty` : '',
        ph ? `PH warranty: ${ph.replace(/^Yes – /, '').replace(/^No PH warranty support$/, 'none')}${contact ? ` (${contact})` : ''}` : '',
        remarks,
      ].filter(Boolean);
      lines.push({
        where,
        category: type,
        brand,
        model,
        price: priceRaw ?? 0,
        vatIncluded: vat ? vat.startsWith('Yes') : null,
        minQty: minQ != null && minQ >= 1 ? Math.round(minQ) : null,
        stock: (({ 'In stock': 'in_stock', 'Low stock': 'low', 'On order': 'on_order', 'Out of stock': 'out_of_stock' }) as Record<string, Stock>)[stockName ?? ''] ?? 'in_stock',
        reading,
        problems,
        shortForm,
        priceNote: noteBits.join(' · ').slice(0, 200),
        productNote: [
          'From the ARMINO4 supplier price form',
          type === 'inverter' && get('compatibleBatteries') ? `compatible batteries: ${get('compatibleBatteries')}` : '',
          ph ? `PH warranty: ${ph}${contact ? ` (${contact})` : ''}` : 'PH warranty: not stated',
          remarks,
        ]
          .filter(Boolean)
          .join('; ')
          .slice(0, 300),
      });
      if (!(priceRaw != null && priceRaw > 0)) problems.push({ field: 'price', level: 'missing', message: 'Unit price is blank.' });
      if (!vat) problems.push({ field: 'vat', level: 'missing', message: 'Choose whether the price includes 12% VAT.' });
      if (!ph) problems.push({ field: 'phWarranty', level: 'check', message: 'PH warranty support not stated.' });
    }
  }
  if (!lines.length) notes.push('No filled-in rows on the Panels, Inverters or Batteries tabs.');
  return {
    formId: SUPPLIER_FORM_ID,
    supplier: { name: f.name ?? '', address: f.address ?? '', contact: f.contact ?? '', phone: f.phone ?? '', email: f.email ?? '', notes: f.notes ?? '' },
    priceDate,
    validUntil,
    lines,
    notes,
  };
}

/** Problems that stop a product from being added from the form (a price can still be saved for a listed product). */
export const blockingProblems = (l: Pick<FormLine, 'problems'>) => l.problems.filter((p) => p.level !== 'check');

/**
 * Adds a panel, inverter or battery that isn't listed yet, with the form's values. The datasheet file is still
 * required (the safety-check values must be checkable against it). The values are saved UNVERIFIED ("typed in by
 * the supplier, not checked yet"): designs flag them until the ARMINO4 team checks them against the datasheet.
 * `team`: the ARMINO4 team adds it for a typed-in supplier (team_add_product, migration 53/57).
 */
export async function addProductFromForm(
  db: SupabaseClient,
  supplierId: string,
  team: boolean,
  line: FormLine,
  datasheet: File,
): Promise<string> {
  const bad = blockingProblems(line);
  if (bad.length) throw new Error(`${line.where}: ${bad[0]!.message}`);
  const built = specFromReading(line.category, line.reading, { id: 'pending', brand: line.brand, model: line.model });
  if (!built.spec) throw new Error(`${line.where}: some datasheet values are missing.`);
  let id: string;
  if (team) {
    const path = await uploadCheckedDatasheet(db, 'armino4', datasheet, { brand: line.brand, model: line.model }, false);
    const { data, error } = await db.rpc('team_add_product', { p_type: line.category, p_brand: line.brand, p_model: line.model, p_datasheet_path: path, p_supplier: supplierId });
    if (error) {
      await db.storage.from(SUPPLIER_FILES_BUCKET).remove([path]);
      throw new Error(error.message);
    }
    id = data as string;
  } else {
    id = await submitProduct(db, supplierId, { type: line.category, brand: line.brand, model: line.model, note: line.productNote }, datasheet);
  }
  const { error } = await db.rpc('save_datasheet_specs', { p_item: id, p_reading: line.reading, p_specs: built.spec, p_problems: built.problems, p_checked: false });
  if (error) throw new Error(`Added, but the values were not saved: ${error.message}. Type them in under "Datasheet specs to check".`);
  return id;
}
