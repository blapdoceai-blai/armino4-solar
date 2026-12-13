/**
 * Typed-in equipment (Billy 13 Dec 2026, migration 89): an installer adds a panel, inverter or battery by typing the
 * brand and model, price, supplier name and address. A listed model only gets the price. A new model needs its key
 * specs typed from the nameplate or datasheet, so the safety checks can run on it; they stay "typed specs, not
 * checked" until the datasheet comes.
 *
 * This module turns the typed boxes into a datasheet reading and then into the engine spec, with the same rules and
 * problem notes as a datasheet read (datasheet-spec.ts), so typed values are checked exactly like read ones.
 */
import { readingFieldLabel, specFromReading, emptyReading, type DatasheetReading, type SpecProblem } from '@armino4/solar-engine';

export type TypedKind = 'panel' | 'inverter' | 'battery';

export interface TypedField {
  key: string;
  label: string;
  /** Where to find it, in plain words. */
  hint?: string;
  required: boolean;
  /** A pick list instead of a number box. */
  options?: { value: string; label: string }[];
  /** Shown only when this returns true for the current values. */
  when?: (v: Record<string, string>) => boolean;
}

const hasBattery = (v: Record<string, string>) => v.batteryType === 'LV' || v.batteryType === 'HV';

export const TYPED_FIELDS: Record<TypedKind, TypedField[]> = {
  inverter: [
    {
      key: 'phase',
      label: 'Phase',
      required: true,
      options: [
        { value: 'single', label: 'Single-phase' },
        { value: 'three', label: 'Three-phase' },
      ],
    },
    {
      key: 'acKw',
      label: 'Rated AC power (kW)',
      hint: 'e.g. 6 for a 6 kW inverter',
      required: true,
    },
    {
      key: 'batteryType',
      label: 'Battery',
      required: true,
      options: [
        { value: 'LV', label: '48 V battery (LV)' },
        { value: 'HV', label: 'High-voltage (HV)' },
        { value: 'none', label: 'None (grid-tie)' },
      ],
    },
    {
      key: 'batteryVoltageMinV',
      label: 'Battery voltage min (V)',
      hint: 'e.g. 40',
      required: true,
      when: hasBattery,
    },
    {
      key: 'batteryVoltageMaxV',
      label: 'Battery voltage max (V)',
      hint: 'e.g. 60',
      required: true,
      when: hasBattery,
    },
    {
      key: 'mpptCount',
      label: 'Number of MPPTs',
      hint: 'PV input section',
      required: true,
    },
    {
      key: 'inputsPerMppt',
      label: 'Strings per MPPT',
      hint: 'often 1',
      required: true,
    },
    {
      key: 'mpptMinV',
      label: 'MPPT range min (V)',
      hint: '"MPPT voltage range", not start-up voltage',
      required: true,
    },
    { key: 'mpptMaxV', label: 'MPPT range max (V)', required: true },
    { key: 'maxDcV', label: 'Max DC input voltage (V)', required: true },
    {
      key: 'maxInputCurrentPerMpptA',
      label: 'Max input current per MPPT (A)',
      required: true,
    },
    {
      key: 'maxIscPerMpptA',
      label: 'Max short-circuit current per MPPT (A)',
      required: true,
    },
    {
      key: 'maxPvKw',
      label: 'Max PV input power (kW)',
      hint: 'blank = 1.3 × AC rating',
      required: false,
    },
    {
      key: 'maxBatteryCurrentA',
      label: 'Max battery charge/discharge current (A)',
      hint: 'for the battery breaker',
      required: false,
      when: hasBattery,
    },
  ],
  panel: [
    {
      key: 'watts',
      label: 'Rated power (W)',
      hint: 'STC column',
      required: true,
    },
    { key: 'vocV', label: 'Voc (V)', required: true },
    { key: 'vmpV', label: 'Vmp (V)', required: true },
    { key: 'iscA', label: 'Isc (A)', required: true },
    { key: 'impA', label: 'Imp (A)', required: true },
    { key: 'lengthMm', label: 'Length (mm)', required: true },
    { key: 'widthMm', label: 'Width (mm)', required: true },
    {
      key: 'tempCoeffVocPct',
      label: 'Temp. coefficient of Voc (%/°C)',
      hint: 'e.g. -0.25; blank = -0.30',
      required: false,
    },
  ],
  battery: [
    {
      key: 'nominalV',
      label: 'Nominal voltage (V)',
      hint: 'e.g. 51.2',
      required: true,
    },
    { key: 'ah', label: 'Capacity (Ah)', hint: 'e.g. 314', required: true },
    { key: 'kwh', label: 'Energy (kWh)', hint: 'e.g. 16.07', required: true },
    {
      key: 'maxDischargeA',
      label: 'Max discharge current (A)',
      required: false,
    },
    { key: 'maxChargeA', label: 'Max charge current (A)', required: false },
  ],
};

/** The fields shown for these values (hidden ones are left out of the reading). */
export const visibleFields = (kind: TypedKind, values: Record<string, string>) => TYPED_FIELDS[kind].filter((f) => !f.when || f.when(values));

/** A typed number: commas and spaces allowed ("1,200"), blank = not typed. */
export function typedNumber(text: string | undefined): number | null {
  const t = (text ?? '').replace(/[,\s₱]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** The typed boxes as a datasheet reading (same shape as an automatic read). */
export function readingFromTyped(kind: TypedKind, values: Record<string, string>): DatasheetReading {
  const r = emptyReading(kind) as unknown as Record<string, unknown>;
  for (const f of visibleFields(kind, values)) {
    const raw = values[f.key];
    if (f.options) r[f.key] = raw || null;
    else r[f.key] = typedNumber(raw);
  }
  if (kind === 'inverter' && r.batteryType === 'none') {
    r.batteryVoltageMinV = null;
    r.batteryVoltageMaxV = null;
    r.maxBatteryCurrentA = null;
  }
  return r as unknown as DatasheetReading;
}

export interface TypedSpecResult {
  /** The engine spec to save, or null while something required is missing or wrong. */
  spec: Record<string, unknown> | null;
  /** Red: must be fixed before saving. */
  blocking: SpecProblem[];
  /** Yellow: saved anyway, shown so the installer can look again. */
  notes: SpecProblem[];
}

/** Typed boxes -> spec, with the same problem notes as a datasheet read. Brand flags never come from the form. */
export function typedSpec(kind: TypedKind, brand: string, model: string, values: Record<string, string>): TypedSpecResult {
  const out = specFromReading(kind, readingFromTyped(kind, values), {
    id: 'typed',
    brand,
    model,
  });
  const blocking = out.problems.filter((p) => p.level !== 'check');
  const notes = out.problems.filter((p) => p.level === 'check');
  return {
    spec: out.spec && !blocking.length ? (out.spec as unknown as Record<string, unknown>) : null,
    blocking,
    notes,
  };
}

/** One line per problem, with the field's name, for the form. */
export const problemText = (p: SpecProblem) => (p.level === 'missing' ? `${readingFieldLabel(p.field)}: needed.` : p.message);

/** The price box: pesos, more than zero, at most ₱5,000,000 (same as the database). */
export function priceProblem(text: string): string | null {
  const n = typedNumber(text);
  if (n == null) return 'Type the price in pesos.';
  if (n <= 0) return 'The price must be more than ₱0.';
  if (n > 5_000_000) return 'That price is too high. Type pesos per piece.';
  return null;
}

/** What the save did, in plain words. */
export function savedText(action: string, name: string, supplier: string): string {
  if (action === 'listed') return `${name} is already listed with checked specs. Your price from ${supplier} is saved and only your company sees it.`;
  if (action === 'mine') return `${name} updated: new price from ${supplier}. Its specs stay "typed, not checked" until its datasheet is added.`;
  return `${name} added with your price from ${supplier}. Only your company sees it. Designs show it as "typed specs, not checked" until you add its datasheet.`;
}
