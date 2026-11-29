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
  prices: PriceEntry[];
  avoidBrands?: string[];
  /** Written inverter–battery confirmations (e.g. the compatibility table), by engine ids. */
  compatibility?: { inverterId: string; batteryId: string }[];
  /** Installer edits to engine lines, keyed by `${option}:${itemId}`. */
  bomEdits?: Record<string, BomEdit>;
  /** Installer-added lines per option. */
  bomExtra?: Partial<Record<OptionLabel, BomLine[]>>;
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
}

export function withCompatibility(inverters: InverterSpec[], compat: { inverterId: string; batteryId: string }[] = []): InverterSpec[] {
  return inverters.map((inv) => {
    const extra = compat.filter((c) => c.inverterId === inv.id).map((c) => c.batteryId);
    if (!extra.length) return inv;
    return { ...inv, compatibleBatteryIds: [...new Set([...inv.compatibleBatteryIds, ...extra])] };
  });
}

export function computeProject(i: ProjectInput): ProjectResult {
  const a = i.assumptions;
  const consumption = consumptionFromMonthlyKwh(i.monthlyKwh, a);
  const options = sizeOptions({
    consumption,
    surfaces: i.surfaces,
    panel: i.panel,
    inverters: withCompatibility(i.inverters, i.compatibility),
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
  return { consumption, options: result, engineVersion: ENGINE_VERSION };
}

