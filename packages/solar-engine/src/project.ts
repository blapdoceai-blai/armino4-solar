/**
 * One call from project inputs to everything the screens and the database need:
 * Good / Better / Best options, each with its safety checks, purchasing list and savings.
 * The web app runs it for the live preview; the save-design server function runs the
 * same code so stored checks cannot be edited from the browser.
 */
import { buildBom } from './bom-builder.js';
import { totalBom, type Bom, type BomLine, type PriceEntry } from './bom.js';
import { consumptionFromMonthlyKwh, type Consumption } from './consumption.js';
import { rowsFromArrays } from './mounting.js';
import { savings, type Savings } from './savings.js';
import { sizeOptions, type DesignOption, type OptionLabel } from './sizing.js';
import type { Assumptions, BatterySpec, InverterSpec, PanelSpec, Surface, SupplyPhase } from './types.js';

export const ENGINE_VERSION = '0.2.0';

export interface ProjectSurface extends Surface {
  /** Panels per mounting row (Phase 1 lite layout). */
  panelsPerRow: number;
}

export interface BomEdit {
  qty?: number;
  unitPricePhp?: number | null;
}

export interface ProjectInput {
  monthlyKwh: number;
  supplyPhase: SupplyPhase;
  assumptions: Assumptions;
  surfaces: ProjectSurface[];
  panel: PanelSpec;
  battery: BatterySpec;
  inverters: InverterSpec[];
  /** The installer's fixed inverter (engine id). Absent: the smallest suitable one per option. */
  inverterId?: string;
  prices: PriceEntry[];
  avoidBrands?: string[];
  /** Written inverter–battery confirmations (e.g. the compatibility table), by engine ids. */
  compatibility?: { inverterId: string; batteryId: string }[];
  /** Installer edits to engine lines, keyed by `${option}:${itemId}`. */
  bomEdits?: Record<string, BomEdit>;
  /** Installer-added lines per option. */
  bomExtra?: Partial<Record<OptionLabel, BomLine[]>>;
  /**
   * With no usable surfaces yet, size on an ideal roof (see billRecommendation) instead of
   * returning empty options. The result is then marked preliminary. Default false (server saves).
   */
  planWithoutSurfaces?: boolean;
}

export interface ProjectOption {
  option: DesignOption;
  bom: Bom;
  savings: Savings;
}

export interface ProjectResult {
  consumption: Consumption;
  options: ProjectOption[];
  engineVersion: string;
  /** Sized on the ideal roof because no surfaces were entered yet: not for quoting. */
  preliminary?: boolean;
}

/**
 * Stand-in for sizing from the bill alone: a flat/south roof with room for every panel, split in
 * two sections so it can use both MPPTs (one surface lands on one MPPT).
 */
export const IDEAL_ROOF: ProjectSurface[] = ['A', 'B'].map((x) => ({
  id: `ideal-roof-${x.toLowerCase()}`,
  name: `Ideal roof ${x} (bill only)`,
  type: 'roof',
  direction: 'S',
  orientationFactor: 1,
  maxPanels: 100,
  panelsPerRow: 8,
}));

export interface BillRecommendation {
  label: OptionLabel;
  targetOffset: number;
  panels: number;
  kWp: number;
  batteryCount: number;
  /** The inverter's PV limit capped the count before the target was reached. */
  cappedByInverter: boolean;
}

/**
 * Step 1 of sizing: how many panels the bill calls for, before the site is surveyed.
 * Assumes an ideal roof with room for every panel; the surfaces then limit it (computeProject).
 */
export function billRecommendation(i: Omit<ProjectInput, 'surfaces'>): BillRecommendation[] {
  const a = i.assumptions;
  const consumption = consumptionFromMonthlyKwh(i.monthlyKwh, a);
  return sizeOptions({
    consumption,
    surfaces: IDEAL_ROOF,
    panel: i.panel,
    inverters: withCompatibility(chosenInverters(i.inverters, i.inverterId), i.compatibility),
    battery: i.battery,
    supplyPhase: i.supplyPhase,
    assumptions: a,
    avoidBrands: i.avoidBrands,
  }).map((o) => ({
    label: o.label,
    targetOffset: o.targetOffset,
    panels: o.production.panels,
    kWp: o.production.kWp,
    batteryCount: o.batteryCount,
    cappedByInverter: o.limitedBySite,
  }));
}

export function withCompatibility(inverters: InverterSpec[], compat: { inverterId: string; batteryId: string }[] = []): InverterSpec[] {
  return inverters.map((inv) => {
    const extra = compat.filter((c) => c.inverterId === inv.id).map((c) => c.batteryId);
    if (!extra.length) return inv;
    return { ...inv, compatibleBatteryIds: [...new Set([...inv.compatibleBatteryIds, ...extra])] };
  });
}

/**
 * A fixed choice limits sizing to that one inverter, even when it does not suit the supply or the
 * battery: the safety checks then say why (phase, battery class). An unknown id falls back to auto.
 */
export function chosenInverters(inverters: InverterSpec[], inverterId?: string): InverterSpec[] {
  const one = inverterId ? inverters.find((x) => x.id === inverterId) : undefined;
  return one ? [one] : inverters;
}

/** Inverters that suit the supply phase and the battery's voltage class (what Auto picks from). */
export function suitableInverters(inverters: InverterSpec[], supplyPhase: SupplyPhase, battery: BatterySpec): InverterSpec[] {
  const cls = battery.nominalV <= 60 ? 'LV' : 'HV';
  return inverters.filter((x) => x.phase === supplyPhase && x.batteryClass === cls);
}

export function computeProject(input: ProjectInput): ProjectResult {
  const preliminary = !!input.planWithoutSurfaces && !input.surfaces.some((s) => s.maxPanels > 0);
  const i = preliminary ? { ...input, surfaces: IDEAL_ROOF } : input;
  const a = i.assumptions;
  const consumption = consumptionFromMonthlyKwh(i.monthlyKwh, a);
  const options = sizeOptions({
    consumption,
    surfaces: i.surfaces,
    panel: i.panel,
    inverters: withCompatibility(chosenInverters(i.inverters, i.inverterId), i.compatibility),
    battery: i.battery,
    supplyPhase: i.supplyPhase,
    assumptions: a,
    avoidBrands: i.avoidBrands,
  });

  const result = options.map((option): ProjectOption => {
    const rows = option.arrays.flatMap((arr) => {
      const s = i.surfaces.find((x) => x.id === arr.surfaceId);
      return rowsFromArrays([arr], s?.panelsPerRow ?? 7);
    });
    const engineBom = buildBom({
      panel: i.panel,
      inverter: option.inverter,
      battery: i.battery,
      batteryCount: option.batteryCount,
      totalPanels: option.production.panels,
      strings: option.strings,
      rows,
      prices: i.prices,
      assumptions: a,
    });
    const lines = engineBom.lines.map((l): BomLine => {
      const e = i.bomEdits?.[`${option.label}:${l.itemId}`];
      if (!e) return l;
      return {
        ...l,
        qty: e.qty ?? l.qty,
        unitPricePhp: e.unitPricePhp !== undefined ? e.unitPricePhp : l.unitPricePhp,
        source: 'manual',
      };
    });
    const bom = totalBom([...lines, ...(i.bomExtra?.[option.label] ?? [])]);
    const sv = savings({
      productionKwhPerDay: option.production.dailyKwh,
      dayLoadKwh: consumption.dayKwh,
      nightLoadKwh: consumption.nightKwh,
      batteryKwh: option.batteryKwh,
      installedCostPhp: bom.totalPhp,
      assumptions: a,
    });
    return { option, bom, savings: sv };
  });
  return { consumption, options: result, engineVersion: ENGINE_VERSION, ...(preliminary ? { preliminary } : {}) };
}


const unitPrice = (prices: PriceEntry[], id: string) => prices.find((x) => x.itemId === id)?.unitPricePhp ?? null;

/**
 * The panel the app recommends: priced first, then Tier 1, then the lowest ₱ per watt.
 * The installer can override it; the safety checks run on whatever is chosen.
 */
export function recommendPanel(panels: PanelSpec[], prices: PriceEntry[]): PanelSpec | undefined {
  const score = (x: PanelSpec) => {
    const p = unitPrice(prices, x.id);
    return [p == null ? 1 : 0, x.tier1 ? 0 : 1, p == null ? 0 : p / x.watts] as const;
  };
  return [...panels].sort((a, b) => cmp(score(a), score(b)))[0];
}

/**
 * Whether a battery can pass with some inverter that suits this supply:
 * 'pass' (on the inverter maker's list), 'warn' (the battery's datasheet names the brand), 'fail'.
 */
export function batteryFit(battery: BatterySpec, inverters: InverterSpec[], supplyPhase: SupplyPhase): 'pass' | 'warn' | 'fail' {
  const fits = suitableInverters(inverters, supplyPhase, battery);
  if (fits.some((x) => x.compatibleBatteryIds.includes(battery.id))) return 'pass';
  const brands = (battery.inverterBrandsListed ?? []).map((b) => b.toLowerCase());
  if (fits.some((x) => brands.includes(x.brand.toLowerCase()))) return 'warn';
  return 'fail';
}

const FIT_RANK = { pass: 0, warn: 1, fail: 2 } as const;

function batteryScore(x: BatterySpec, inverters: InverterSpec[], supplyPhase: SupplyPhase, prices: PriceEntry[]): readonly number[] {
  const p = unitPrice(prices, x.id);
  return [FIT_RANK[batteryFit(x, inverters, supplyPhase)], p == null ? 1 : 0, p == null ? 0 : p / x.kwh];
}

/**
 * The battery the app recommends: the best compatibility first, even when it costs more (Billy,
 * 2026-11-30), then priced models, then the lowest ₱ per kWh. A recommended battery without a
 * price needs one before the quote (the web app asks for it).
 * Pass `inverters` already merged with written confirmations (withCompatibility).
 */
export function recommendBattery(batteries: BatterySpec[], inverters: InverterSpec[], supplyPhase: SupplyPhase, prices: PriceEntry[]): BatterySpec | undefined {
  return [...batteries].sort((a, b) => cmp(batteryScore(a, inverters, supplyPhase, prices), batteryScore(b, inverters, supplyPhase, prices)))[0];
}

/** Batteries with better compatibility than `current`, best first (for the red BATTERY_COMPAT remark). */
export function batteryAlternatives(
  current: BatterySpec,
  batteries: BatterySpec[],
  inverters: InverterSpec[],
  supplyPhase: SupplyPhase,
  prices: PriceEntry[],
): { battery: BatterySpec; fit: 'pass' | 'warn'; unitPricePhp: number | null }[] {
  const mine = FIT_RANK[batteryFit(current, inverters, supplyPhase)];
  return batteries
    .map((battery) => ({ battery, fit: batteryFit(battery, inverters, supplyPhase), unitPricePhp: unitPrice(prices, battery.id) }))
    .filter((x): x is { battery: BatterySpec; fit: 'pass' | 'warn'; unitPricePhp: number | null } => x.fit !== 'fail' && FIT_RANK[x.fit] < mine)
    .sort((a, b) => cmp(batteryScore(a.battery, inverters, supplyPhase, prices), batteryScore(b.battery, inverters, supplyPhase, prices)));
}

function cmp(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}
