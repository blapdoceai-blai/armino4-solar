/**
 * Shared types for the ARMINO4 Solar Edition engine.
 * Units: kWh, kW, W, V, A, mm, PHP. Percent-like values are fractions (0.4 = 40%).
 */

import type { ApplianceLoad, UsageSource } from './load-list.js';

export type SupplyPhase = 'single' | 'three';
export type BatteryClass = 'LV' | 'HV';
export type SurfaceType = 'roof' | 'wall' | 'carport';
export type Direction = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' | 'flat' | 'unknown';

/** Every default from doc 02 §1. All user-editable; store with every design. */
export interface Assumptions {
  /**
   * The client's electric utility (utilities.ts, 2026-12-07): 'meralco', 'davao-light', 'other', ...
   * Missing = Meralco (projects saved before 2026-12-07, doc 04).
   */
  utilityId?: string;
  /** Utility name typed by the installer when utilityId is 'other' (e.g. "CEBECO I"). */
  utilityName?: string;
  /** The utility's residential rate, PHP/kWh (all-in: bill ₱ ÷ kWh). */
  ratePhpPerKwh: number;
  /** Date the rate was looked up (ISO). Shown next to every number that uses it. */
  rateDate: string;
  daysPerMonth: number;
  peakSunHours: number;
  /** System derating (heat, wiring, inverter, soiling). */
  derating: number;
  /** Share of daily usage between 6 pm and 6 am. */
  nightShare: number;
  /** Battery usable depth of discharge. */
  batteryDoD: number;
  /** Battery charging efficiency. */
  chargeEfficiency: number;
  /** Cold-weather Voc multiplier (doc 02: 1.01–1.02). */
  coldVocFactor: number;
  /** Hot cell temperature used for hot-Vmp check, °C. */
  hotCellTempC: number;
  /** Required margin above MPPT minimum at hot Vmp (0.1 = 10%). */
  mpptMinMargin: number;
  /** Target offsets for Good / Better / Best. */
  targetOffsetGood: number;
  targetOffsetBetter: number;
  targetOffsetBest: number;
  /** Brownout reserve added to the Best option battery, kWh usable. */
  brownoutReserveKwh: number;
  /** Mounting spares on small parts (doc 02 §8: 5–10%). */
  mountingSparesPct: number;
  /** Solar output on a cloudy day vs. a full-sun day (for battery fill time). Default 0.5. */
  cloudyFactor: number;
  /** Solar output on a rainy day vs. a full-sun day. Default 0.2. */
  rainyFactor: number;
  /** Essential loads on the backup panel, kW (Billy 2026-11-30: backup is an essential-loads panel, not the whole house). */
  backupLoadKw: number;
  /**
   * Loads the client keeps running in a brownout (2026-12-01). The ticked ones' running total replaces
   * backupLoadKw in the backup checks and drawings, and sets the brownout hours per option.
   */
  backupLoads?: BackupLoad[];
  /** Battery-to-AC efficiency in backup (battery discharge × inverter). Default 0.95. */
  backupEfficiency?: number;
  /**
   * What happens to surplus solar that the house and battery can't use (2026-12-01).
   * 'zero' (default, doc 02 §9): no export, the surplus is wasted.
   * 'net-metering': exported to the utility under net metering and credited at exportCreditPhpPerKwh.
   */
  exportMode: ExportMode;
  /** Net-metering credit per exported kWh. ERC rules credit exports at the DU's blended generation cost, not the retail rate. */
  exportCreditPhpPerKwh: number;
  /** Month the export credit was looked up (ISO). */
  exportCreditDate: string;
  /**
   * The utility's fixed charges per month that stay on the bill whatever the solar does (metering + supply
   * per customer, with VAT). Kept for saved designs; nothing is sized from it. Default ₱25.76 (Nov 2026).
   */
  fixedChargesPhpPerMonth?: number;
  /** Month the fixed charges were looked up (ISO). */
  fixedChargesDate?: string;
  /**
   * Where the monthly kWh comes from (2026-12-02). 'bill' (default): bills or the typed figure.
   * 'appliances': the load list below sets the monthly kWh, the night share and the brownout loads
   * (applyLoadList), for new houses with no bill history.
   */
  usageSource?: UsageSource;
  /** The client's appliances (load list builder). */
  loadList?: ApplianceLoad[];
  /**
   * Switch that moves the essential loads between the inverter and the grid (Billy 2026-12-25).
   * Missing or 'manual': hand-operated changeover I-0-II. 'ats': automatic transfer switch.
   */
  transferSwitch?: 'manual' | 'ats';
  /** Allowance for loads not on the list (standby, small appliances), as a fraction. Default 0.1. */
  loadAllowance?: number;
}

export type ExportMode = 'zero' | 'net-metering';

/** One appliance on the brownout list. */
export interface BackupLoad {
  id: string;
  name: string;
  /** Running watts each. */
  watts: number;
  qty: number;
  /** Hours used on a typical day (a ref's compressor runs about 10 of 24). */
  hoursPerDay: number;
  /** Ticked: kept running in a brownout. */
  on: boolean;
  /** Has a motor or compressor (start surge). */
  motor?: boolean;
}

export interface PanelSpec {
  id: string;
  brand: string;
  model: string;
  watts: number;
  vocV: number;
  vmpV: number;
  iscA: number;
  impA: number;
  /** %/°C, negative (e.g. -0.25). */
  tempCoeffVocPct?: number;
  /** %/°C, negative. Falls back to tempCoeffPmaxPct, then -0.30. */
  tempCoeffVmpPct?: number;
  tempCoeffPmaxPct?: number;
  maxSeriesFuseA?: number;
  lengthMm: number;
  widthMm: number;
  tier1: boolean;
  /** Datasheet product and performance (power output) warranty, years (proposal cards). */
  productWarrantyYears?: number;
  performanceWarrantyYears?: number;
  /** True while the values are an automatic datasheet reading nobody has checked yet (2026-12-04). */
  specsUnverified?: boolean;
}

export interface InverterSpec {
  id: string;
  brand: string;
  model: string;
  phase: SupplyPhase;
  /** Hybrid inverters carry a battery class; grid-tie only => undefined. */
  batteryClass?: BatteryClass;
  batteryVoltageRangeV?: [number, number];
  acKw: number;
  mpptCount: number;
  /** String inputs per MPPT. */
  inputsPerMppt: number;
  mpptRangeV: [number, number];
  maxDcV: number;
  /** Voltage at which the inverter goes to standby (GoodWe ES Uniq: 560 V). Design limit = min(maxDcV, standbyDcV). */
  standbyDcV?: number;
  /** Max operating input current per MPPT, A. */
  maxInputCurrentPerMpptA: number;
  /** Max short-circuit current per MPPT, A. */
  maxIscPerMpptA: number;
  /** Max operating current per string input, A (GoodWe ES Uniq: 16 A). */
  maxInputCurrentPerInputA?: number;
  /**
   * Trackers that differ from each other (Deye SUN-10K-SG06LP1-EU-CM3: 36 + 18 + 18 A, 2 + 1 + 1 strings),
   * MPPT 1 first. Each entry replaces inputsPerMppt and the two per-MPPT currents for that tracker;
   * those fields then hold the smallest tracker's values.
   */
  mppts?: { inputs: number; maxInputCurrentA: number; maxIscA: number }[];
  /** Max PV array size, kWp. */
  maxPvKwp: number;
  /** Datasheet max AC output current, A (protection sizing; else rated kW ÷ 230 V). */
  maxAcOutputA?: number;
  /** Datasheet max AC input current from the grid, A. */
  maxAcInputA?: number;
  /** Max continuous grid-to-load pass-through, A (Deye SG01LP1: 100 A). */
  acPassThroughA?: number;
  /** Max battery charge/discharge current, A (else kW ÷ 48 V). */
  maxBatteryCurrentA?: number;
  /** Battery catalog ids confirmed compatible in writing. */
  compatibleBatteryIds: string[];
  /** True while the values are a best reading, not checked against the datasheet or box label. */
  specsUnverified?: boolean;
  tier1OrKnownBrand: boolean;
  /** Datasheet standard product warranty, years (proposal cards). */
  warrantyYears?: number;
}

export interface BatterySpec {
  id: string;
  brand: string;
  model: string;
  nominalV: number;
  ah: number;
  kwh: number;
  maxChargeA?: number;
  maxDischargeA?: number;
  ip?: string;
  knownBrand: boolean;
  /** Inverter brands the battery's own datasheet lists as compatible (not the inverter maker's list). */
  inverterBrandsListed?: string[];
  /** Datasheet cycle life (e.g. 8000), at its stated DoD. */
  cycleLife?: number;
  /** Datasheet depth of discharge, % (e.g. 95). */
  dodPct?: number;
  /** Product warranty, years. */
  warrantyYears?: number;
  /** True while the values are an automatic datasheet reading nobody has checked yet (2026-12-04). */
  specsUnverified?: boolean;
  /** Prospective short-circuit current at the terminals, A (datasheet). Needed for BT-02 interrupting rating. */
  shortCircuitA?: number;
}

export interface Surface {
  id: string;
  name: string;
  type: SurfaceType;
  direction: Direction;
  /** Production factor vs. an ideal roof panel (doc 02 §1: W/E wall 0.5, N wall 0.3). */
  orientationFactor: number;
  /** Max panels that fit (Phase 1 lite: entered; Phase 2: polygon fit). */
  maxPanels: number;
  /**
   * Surfaces with the same group are confirmed to share azimuth and tilt (e.g. doc 04 Rev C: carport
   * matches Roof 2, Billy 2026-12-07), so they may share one MPPT without the "confirm direction" warning.
   */
  orientationGroup?: string;
}

export interface ArrayOnSurface {
  surfaceId: string;
  panels: number;
}

/** One series string, landed on a specific MPPT and input. */
export interface StringDef {
  surfaceId: string;
  series: number;
  mppt: number; // 1-based
  input: number; // 1-based input on that MPPT; several strings on one input = paralleled in a combiner
  /**
   * Other surfaces this one series string continues onto (doc 04 Rev C MPPT 2: Roof 2 (4) + carport (4)).
   * The orientation check treats them like strings on the same MPPT: different directions fail.
   */
  alsoSurfaceIds?: string[];
}

export interface Bill {
  period: string;
  kwh?: number;
  amountPhp?: number;
}

export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface CheckResult {
  code: string;
  status: CheckStatus;
  value?: number | string;
  limit?: number | string;
  message: string;
}
