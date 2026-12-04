/**
 * Datasheet reading types (2026-12-04). No imports on purpose: the datasheet reader package and the
 * read-datasheet edge function import these types straight from here.
 */
export type DatasheetItemType = 'panel' | 'inverter' | 'battery';

type N = number | null;

export interface PanelReading {
  /** Rated power (Pmax, STC) of the exact model, W. */
  watts: N;
  vocV: N;
  vmpV: N;
  iscA: N;
  impA: N;
  /** %/°C, negative. */
  tempCoeffVocPct: N;
  tempCoeffPmaxPct: N;
  maxSeriesFuseA: N;
  lengthMm: N;
  widthMm: N;
  /** Information only (not used by the checks). */
  maxSystemVoltageV?: N;
  productWarrantyYears?: N;
}

export interface MpptReading {
  inputs: N;
  maxInputCurrentA: N;
  maxIscA: N;
}

export interface InverterReading {
  phase: 'single' | 'three' | null;
  /** Rated AC output power, kW. */
  acKw: N;
  /** 'none' = grid-tie only. */
  batteryType: 'LV' | 'HV' | 'none' | null;
  batteryVoltageMinV: N;
  batteryVoltageMaxV: N;
  maxBatteryCurrentA: N;
  mpptCount: N;
  /** String inputs per MPPT when all trackers are the same. */
  inputsPerMppt: N;
  mpptMinV: N;
  mpptMaxV: N;
  maxDcV: N;
  /** Max operating input current per MPPT, A, when all trackers are the same. */
  maxInputCurrentPerMpptA: N;
  /** Max short-circuit current per MPPT, A, when all trackers are the same. */
  maxIscPerMpptA: N;
  /** One entry per tracker, MPPT 1 first, when the datasheet lists them separately (e.g. 36 / 18 / 18 A). */
  mppts: MpptReading[] | null;
  /** Max PV array (DC input) power, kW. */
  maxPvKw: N;
  maxAcOutputA: N;
  maxAcInputA: N;
  acPassThroughA: N;
}

export interface BatteryReading {
  nominalV: N;
  ah: N;
  /** Usable or nominal energy as printed, kWh. */
  kwh: N;
  maxChargeA: N;
  maxDischargeA: N;
  /** e.g. 'IP65'. */
  ip: string | null;
  cycleLife: N;
  dodPct: N;
  warrantyYears: N;
  /** Inverter brands the battery datasheet lists as compatible. */
  inverterBrandsListed: string[] | null;
}

export type DatasheetReading = PanelReading | InverterReading | BatteryReading;

export interface SpecIdentity {
  /** Catalog engine id. */
  id: string;
  brand: string;
  model: string;
  /** Panel: brand is BNEF Tier 1 (from the catalog, never the datasheet). */
  tier1?: boolean;
  /** Inverter / battery: brand is known with PH support (from the catalog). */
  knownBrand?: boolean;
}

export interface SpecProblem {
  field: string;
  /** 'missing' and 'error' block a verified save; 'check' is a look-twice note. */
  level: 'missing' | 'error' | 'check';
  message: string;
  /** A reader note's other value for one reading field (camelCase): the review screen's "Use this" button. */
  suggest?: { field: string; value: number };
  /**
   * A 'check' note that means a value may be wrong (columns swapped, numbers that don't add up, another
   * model's column): the product is not checked automatically and waits for the ARMINO4 team.
   */
  hold?: boolean;
}

export interface SpecFromReading<S> {
  /** Null while a required value is missing. */
  spec: S | null;
  problems: SpecProblem[];
}
