/**
 * Datasheet readings -> engine specs (2026-12-04, Billy: suppliers attach datasheets and the app reads them).
 *
 * A reading is what was read off one datasheet, field by field, with null for anything not printed.
 * It comes from the datasheet reader (Claude) or from a person typing in the review screen. This module
 * turns it into the PanelSpec / InverterSpec / BatterySpec the safety checks run on, and lists what is
 * missing or doesn't add up, so a reviewer knows where to look in the PDF.
 *
 * Specs made from a reading are always `specsUnverified: true` until a person checks them against the
 * datasheet (the review screen clears it). Brand flags (Tier 1, known brand) are never read from the
 * datasheet: they come from the catalog.
 */
import type { BatteryClass, BatterySpec, InverterSpec, PanelSpec } from './types.js';
import type {
  BatteryReading,
  DatasheetItemType,
  DatasheetReading,
  InverterReading,
  PanelReading,
  SpecFromReading,
  SpecIdentity,
  SpecProblem,
} from './datasheet-reading.js';

export type * from './datasheet-reading.js';

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const r2 = (x: number) => Math.round(x * 100) / 100;

const LABELS: Record<string, string> = {
  watts: 'Rated power (W)',
  vocV: 'Voc (V)',
  vmpV: 'Vmp (V)',
  iscA: 'Isc (A)',
  impA: 'Imp (A)',
  tempCoeffVocPct: 'Temp. coefficient of Voc (%/°C)',
  tempCoeffPmaxPct: 'Temp. coefficient of Pmax (%/°C)',
  maxSeriesFuseA: 'Max series fuse (A)',
  lengthMm: 'Length (mm)',
  widthMm: 'Width (mm)',
  phase: 'Phase',
  acKw: 'Rated AC power (kW)',
  batteryType: 'Battery type (LV / HV / none)',
  batteryVoltageMinV: 'Battery voltage min (V)',
  batteryVoltageMaxV: 'Battery voltage max (V)',
  mpptCount: 'Number of MPPTs',
  inputsPerMppt: 'Strings per MPPT',
  mpptMinV: 'MPPT range min (V)',
  mpptMaxV: 'MPPT range max (V)',
  maxDcV: 'Max DC input voltage (V)',
  maxInputCurrentPerMpptA: 'Max input current per MPPT (A)',
  maxIscPerMpptA: 'Max short-circuit current per MPPT (A)',
  maxPvKw: 'Max PV input power (kW)',
  nominalV: 'Nominal voltage (V)',
  ah: 'Capacity (Ah)',
  kwh: 'Energy (kWh)',
  dodPct: 'Depth of discharge (%)',
  cycleLife: 'Cycle life',
};
export const readingFieldLabel = (field: string) => LABELS[field] ?? field;

function need(problems: SpecProblem[], reading: object, fields: string[]): void {
  for (const f of fields) {
    const v = (reading as Record<string, unknown>)[f];
    if (v == null || (typeof v === 'number' && !Number.isFinite(v)) || v === '')
      problems.push({ field: f, level: 'missing', message: `${readingFieldLabel(f)} was not found. Find it in the datasheet and type it in.` });
  }
}


// ---------------------------------------------------------------- panels

export function panelFromReading(r: PanelReading, who: SpecIdentity): SpecFromReading<PanelSpec> {
  const problems: SpecProblem[] = [];
  need(problems, r, ['watts', 'vocV', 'vmpV', 'iscA', 'impA', 'lengthMm', 'widthMm']);
  if (r.tempCoeffVocPct == null)
    problems.push({ field: 'tempCoeffVocPct', level: 'check', message: 'No Voc temperature coefficient found: the cold-morning Voc check uses the safety default (-0.30 %/°C).' });
  if (problems.some((p) => p.level === 'missing')) return { spec: null, problems };
  const spec: PanelSpec = {
    id: who.id,
    brand: who.brand,
    model: who.model,
    watts: r.watts!,
    vocV: r.vocV!,
    vmpV: r.vmpV!,
    iscA: r.iscA!,
    impA: r.impA!,
    ...(num(r.tempCoeffVocPct) != null ? { tempCoeffVocPct: -Math.abs(r.tempCoeffVocPct!) } : {}),
    ...(num(r.tempCoeffPmaxPct) != null ? { tempCoeffPmaxPct: -Math.abs(r.tempCoeffPmaxPct!) } : {}),
    ...(num(r.maxSeriesFuseA) != null ? { maxSeriesFuseA: r.maxSeriesFuseA! } : {}),
    lengthMm: r.lengthMm!,
    widthMm: r.widthMm!,
    tier1: !!who.tier1,
    specsUnverified: true,
  };
  problems.push(...panelProblems(spec));
  return { spec, problems };
}

/** Values that don't add up on a panel spec. */
export function panelProblems(p: PanelSpec): SpecProblem[] {
  const out: SpecProblem[] = [];
  if (p.vmpV >= p.vocV) out.push({ field: 'vmpV', level: 'error', message: `Vmp ${p.vmpV} V must be below Voc ${p.vocV} V. A column may be swapped.` });
  if (p.impA >= p.iscA) out.push({ field: 'impA', level: 'error', message: `Imp ${p.impA} A must be below Isc ${p.iscA} A. A column may be swapped.` });
  if (p.vocV < 20 || p.vocV > 120) out.push({ field: 'vocV', level: 'error', message: `Voc ${p.vocV} V is outside 20–120 V for one module.` });
  if (p.watts < 100 || p.watts > 1000) out.push({ field: 'watts', level: 'error', message: `${p.watts} W is outside 100–1,000 W for one module.` });
  const pmp = p.vmpV * p.impA;
  if (Math.abs(pmp - p.watts) / p.watts > 0.03)
    out.push({ field: 'watts', level: 'check', hold: true, message: `Vmp × Imp = ${Math.round(pmp)} W, not ${p.watts} W. Check that all values come from the ${p.watts} W column (STC, not NOCT).` });
  if (p.tempCoeffVocPct != null && (p.tempCoeffVocPct < -0.5 || p.tempCoeffVocPct > -0.1))
    out.push({ field: 'tempCoeffVocPct', level: 'check', hold: true, message: `Voc temperature coefficient ${p.tempCoeffVocPct} %/°C is unusual (normally -0.20 to -0.35). It may be the Isc coefficient.` });
  if (p.tempCoeffPmaxPct != null && (p.tempCoeffPmaxPct < -0.6 || p.tempCoeffPmaxPct > -0.2))
    out.push({ field: 'tempCoeffPmaxPct', level: 'check', hold: true, message: `Pmax temperature coefficient ${p.tempCoeffPmaxPct} %/°C is unusual (normally -0.25 to -0.40).` });
  if (p.lengthMm < 1000 || p.lengthMm > 2600 || p.widthMm < 600 || p.widthMm > 1400 || p.widthMm > p.lengthMm)
    out.push({ field: 'lengthMm', level: 'error', message: `${p.lengthMm} × ${p.widthMm} mm doesn't look like a module size (length first, in mm).` });
  return out;
}

// ---------------------------------------------------------------- inverters

export function inverterFromReading(r: InverterReading, who: SpecIdentity): SpecFromReading<InverterSpec> {
  const problems: SpecProblem[] = [];
  const perTracker = Array.isArray(r.mppts) && r.mppts.length > 0 && r.mppts.every((m) => num(m.inputs) != null && num(m.maxInputCurrentA) != null && num(m.maxIscA) != null);
  need(problems, r, ['phase', 'acKw', 'batteryType', 'mpptMinV', 'mpptMaxV', 'maxDcV']);
  if (!perTracker) need(problems, r, ['mpptCount', 'inputsPerMppt', 'maxInputCurrentPerMpptA', 'maxIscPerMpptA']);
  if (r.batteryType && r.batteryType !== 'none' && (r.batteryVoltageMinV == null || r.batteryVoltageMaxV == null))
    problems.push({ field: 'batteryVoltageMinV', level: 'missing', message: 'Battery voltage range was not found. Find it in the datasheet and type it in.' });
  if (problems.some((p) => p.level === 'missing')) return { spec: null, problems };

  const trackers = perTracker
    ? r.mppts!.map((m) => ({ inputs: m.inputs!, maxInputCurrentA: m.maxInputCurrentA!, maxIscA: m.maxIscA! }))
    : null;
  const allSame = trackers ? trackers.every((t) => t.inputs === trackers[0]!.inputs && t.maxInputCurrentA === trackers[0]!.maxInputCurrentA && t.maxIscA === trackers[0]!.maxIscA) : true;
  const mpptCount = trackers ? trackers.length : r.mpptCount!;
  let maxPvKwp = num(r.maxPvKw);
  if (maxPvKwp == null) {
    maxPvKwp = r2(1.3 * r.acKw!);
    problems.push({ field: 'maxPvKw', level: 'check', message: `No max PV input power found: using 1.3 × the AC rating (${maxPvKwp} kWp). Type the datasheet value if it is printed.` });
  }
  const hybrid = r.batteryType === 'LV' || r.batteryType === 'HV';
  const spec: InverterSpec = {
    id: who.id,
    brand: who.brand,
    model: who.model,
    phase: r.phase!,
    ...(hybrid ? { batteryClass: r.batteryType as BatteryClass, batteryVoltageRangeV: [r.batteryVoltageMinV!, r.batteryVoltageMaxV!] as [number, number] } : {}),
    acKw: r.acKw!,
    mpptCount,
    inputsPerMppt: trackers ? Math.min(...trackers.map((t) => t.inputs)) : r.inputsPerMppt!,
    mpptRangeV: [r.mpptMinV!, r.mpptMaxV!],
    maxDcV: r.maxDcV!,
    maxInputCurrentPerMpptA: trackers ? Math.min(...trackers.map((t) => t.maxInputCurrentA)) : r.maxInputCurrentPerMpptA!,
    maxIscPerMpptA: trackers ? Math.min(...trackers.map((t) => t.maxIscA)) : r.maxIscPerMpptA!,
    ...(trackers && !allSame ? { mppts: trackers } : {}),
    maxPvKwp,
    ...(num(r.maxAcOutputA) != null ? { maxAcOutputA: r.maxAcOutputA! } : {}),
    ...(num(r.maxAcInputA) != null ? { maxAcInputA: r.maxAcInputA! } : {}),
    ...(num(r.acPassThroughA) != null ? { acPassThroughA: r.acPassThroughA! } : {}),
    ...(hybrid && num(r.maxBatteryCurrentA) != null ? { maxBatteryCurrentA: r.maxBatteryCurrentA! } : {}),
    compatibleBatteryIds: [],
    specsUnverified: true,
    tier1OrKnownBrand: !!who.knownBrand,
  };
  problems.push(...inverterProblems(spec));
  return { spec, problems };
}

export function inverterProblems(s: InverterSpec): SpecProblem[] {
  const out: SpecProblem[] = [];
  const [lo, hi] = s.mpptRangeV;
  if (lo >= hi) out.push({ field: 'mpptMinV', level: 'error', message: `MPPT range ${lo}–${hi} V: the minimum must be below the maximum.` });
  if (hi > s.maxDcV) out.push({ field: 'mpptMaxV', level: 'error', message: `MPPT maximum ${hi} V is above the max DC input ${s.maxDcV} V.` });
  if (s.maxDcV < 100 || s.maxDcV > 1500) out.push({ field: 'maxDcV', level: 'error', message: `Max DC input ${s.maxDcV} V is outside 100–1,500 V.` });
  if (lo < 50 && s.maxDcV > 200)
    out.push({ field: 'mpptMinV', level: 'check', hold: true, message: `MPPT minimum ${lo} V looks like the start-up voltage. Use the "MPPT voltage range" (full-load range if both are printed).` });
  if (s.acKw < 0.5 || s.acKw > 150) out.push({ field: 'acKw', level: 'error', message: `${s.acKw} kW is outside 0.5–150 kW. Type kW, not W.` });
  if (!Number.isInteger(s.mpptCount) || s.mpptCount < 1 || s.mpptCount > 12) out.push({ field: 'mpptCount', level: 'error', message: `${s.mpptCount} MPPTs is not a whole number from 1 to 12.` });
  if (s.maxIscPerMpptA < s.maxInputCurrentPerMpptA) out.push({ field: 'maxIscPerMpptA', level: 'error', message: `Max short-circuit current ${s.maxIscPerMpptA} A is below the max input current ${s.maxInputCurrentPerMpptA} A. They may be swapped.` });
  if (s.batteryVoltageRangeV) {
    const [bLo, bHi] = s.batteryVoltageRangeV;
    if (bLo >= bHi) out.push({ field: 'batteryVoltageMinV', level: 'error', message: `Battery voltage range ${bLo}–${bHi} V: the minimum must be below the maximum.` });
    const lv = bHi <= 70;
    if (s.batteryClass === 'LV' && !lv) out.push({ field: 'batteryType', level: 'error', message: `Battery range up to ${bHi} V is high-voltage, but the type says LV (48 V).` });
    if (s.batteryClass === 'LV' && bHi <= 32)
      out.push({ field: 'batteryVoltageMaxV', level: 'check', message: `Battery range ${bLo}–${bHi} V: this inverter takes a 24 V battery, not 48 V. Designs pair it only with 24 V batteries.` });
    if (s.batteryClass === 'HV' && lv) out.push({ field: 'batteryType', level: 'error', message: `Battery range ${bLo}–${bHi} V is a 48 V (LV) range, but the type says HV.` });
  }
  if (s.maxAcOutputA != null) {
    // Rated AC current should match the kW rating (230 V single-phase, 400 V three-phase), within the usual allowance.
    const expected = (s.acKw * 1000) / (s.phase === 'three' ? 400 * Math.sqrt(3) : 230);
    const ratio = s.maxAcOutputA / expected;
    if (ratio < 0.85 || ratio > 1.6)
      out.push({
        field: 'maxAcOutputA',
        level: 'check',
        hold: true,
        message: `Max AC output ${s.maxAcOutputA} A doesn't match ${s.acKw} kW (about ${Math.round(expected * 10) / 10} A at ${s.phase === 'three' ? '400 V three-phase' : '230 V'}). Check the column.`,
      });
  }
  if (s.maxPvKwp < s.acKw) out.push({ field: 'maxPvKw', level: 'check', hold: true, message: `Max PV input ${s.maxPvKwp} kW is below the AC rating ${s.acKw} kW. Check that it is the PV (DC) input power.` });
  return out;
}

// ---------------------------------------------------------------- batteries

export function batteryFromReading(r: BatteryReading, who: SpecIdentity): SpecFromReading<BatterySpec> {
  const problems: SpecProblem[] = [];
  need(problems, r, ['nominalV', 'ah', 'kwh']);
  if (r.maxChargeA == null || r.maxDischargeA == null)
    problems.push({ field: 'maxDischargeA', level: 'check', message: 'Max charge/discharge current not found: battery fuse and backup checks will estimate it.' });
  if (problems.some((p) => p.level === 'missing')) return { spec: null, problems };
  const brands = (r.inverterBrandsListed ?? []).map((b) => b.trim()).filter(Boolean);
  const spec: BatterySpec = {
    id: who.id,
    brand: who.brand,
    model: who.model,
    nominalV: r.nominalV!,
    ah: r.ah!,
    kwh: r.kwh!,
    ...(num(r.maxChargeA) != null ? { maxChargeA: r.maxChargeA! } : {}),
    ...(num(r.maxDischargeA) != null ? { maxDischargeA: r.maxDischargeA! } : {}),
    ...(r.ip ? { ip: r.ip.trim().toUpperCase() } : {}),
    knownBrand: !!who.knownBrand,
    ...(brands.length ? { inverterBrandsListed: brands } : {}),
    ...(num(r.cycleLife) != null ? { cycleLife: r.cycleLife! } : {}),
    ...(num(r.dodPct) != null ? { dodPct: r.dodPct! } : {}),
    ...(num(r.warrantyYears) != null ? { warrantyYears: r.warrantyYears! } : {}),
    specsUnverified: true,
  };
  problems.push(...batteryProblems(spec));
  return { spec, problems };
}

export function batteryProblems(b: BatterySpec): SpecProblem[] {
  const out: SpecProblem[] = [];
  const calc = (b.nominalV * b.ah) / 1000;
  if (Math.abs(calc - b.kwh) / b.kwh > 0.1)
    out.push({ field: 'kwh', level: 'check', hold: true, message: `${b.nominalV} V × ${b.ah} Ah = ${r2(calc)} kWh, not ${b.kwh} kWh. Check whether one of them is the usable or the per-module value.` });
  if (b.nominalV < 20 || (b.nominalV > 30 && b.nominalV < 40) || (b.nominalV > 60 && b.nominalV < 80) || b.nominalV > 1000)
    out.push({ field: 'nominalV', level: 'error', message: `${b.nominalV} V is not a 24 V or 48 V (LV) or a high-voltage battery.` });
  if (b.kwh < 1 || b.kwh > 100) out.push({ field: 'kwh', level: 'error', message: `${b.kwh} kWh is outside 1–100 kWh. Type kWh, not Wh.` });
  if (b.dodPct != null && (b.dodPct < 50 || b.dodPct > 100)) out.push({ field: 'dodPct', level: 'error', message: `Depth of discharge ${b.dodPct}% is outside 50–100%.` });
  if (b.maxChargeA != null && b.maxDischargeA != null && b.maxDischargeA < b.maxChargeA * 0.5)
    out.push({ field: 'maxDischargeA', level: 'check', hold: true, message: 'Max discharge current is much lower than max charge current. Check the columns.' });
  return out;
}

// ---------------------------------------------------------------- any type

export function specFromReading(type: DatasheetItemType, r: DatasheetReading, who: SpecIdentity): SpecFromReading<PanelSpec | InverterSpec | BatterySpec> {
  if (type === 'panel') return panelFromReading(r as PanelReading, who);
  if (type === 'inverter') return inverterFromReading(r as InverterReading, who);
  return batteryFromReading(r as BatteryReading, who);
}

/** True when a person may mark these specs checked (nothing missing, nothing impossible). */
export const readingCanBeVerified = (x: SpecFromReading<unknown>) => x.spec != null && !x.problems.some((p) => p.level !== 'check');

/**
 * The automatic check after one datasheet read (Billy 2026-12-04): nothing missing, nothing impossible and no
 * note that a value may be wrong (here or in `extra`, the reader's own notes). Passing products are ready for
 * designs without anyone marking them checked; the rest wait for the ARMINO4 team.
 */
export const readingPassesAutoCheck = (x: SpecFromReading<unknown>, extra: SpecProblem[] = []) =>
  x.spec != null && ![...x.problems, ...extra].some((p) => p.level !== 'check' || p.hold);

/** What keeps a product from being checked automatically, for the "waiting for the team" note. */
export const autoCheckBlockers = (x: SpecFromReading<unknown>, extra: SpecProblem[] = []) =>
  [...extra, ...x.problems].filter((p) => p.level !== 'check' || p.hold);

/** An empty reading of a type, for typing specs in by hand. */
export function emptyReading(type: DatasheetItemType): DatasheetReading {
  if (type === 'panel')
    return { watts: null, vocV: null, vmpV: null, iscA: null, impA: null, tempCoeffVocPct: null, tempCoeffPmaxPct: null, maxSeriesFuseA: null, lengthMm: null, widthMm: null };
  if (type === 'inverter')
    return {
      phase: null, acKw: null, batteryType: null, batteryVoltageMinV: null, batteryVoltageMaxV: null, maxBatteryCurrentA: null, mpptCount: null, inputsPerMppt: null,
      mpptMinV: null, mpptMaxV: null, maxDcV: null, maxInputCurrentPerMpptA: null, maxIscPerMpptA: null, mppts: null, maxPvKw: null, maxAcOutputA: null, maxAcInputA: null, acPassThroughA: null,
    };
  return { nominalV: null, ah: null, kwh: null, maxChargeA: null, maxDischargeA: null, ip: null, cycleLife: null, dodPct: null, warrantyYears: null, inverterBrandsListed: null };
}
