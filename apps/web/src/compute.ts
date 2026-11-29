import {
  buildBom,
  catalog,
  consumptionFromMonthlyKwh,
  rowsFromArrays,
  savings,
  sizeOptions,
  totalBom,
  type Bom,
  type CheckResult,
  type Consumption,
  type DesignOption,
  type Savings,
} from '@armino4/solar-engine';
import { BATTERIES, INVERTERS, PANELS, type Override, type ProjectState } from './state';

export interface EffectiveCheck extends CheckResult {
  override?: Override;
  /** fail with no engineer override → blocks the quote. */
  blocking: boolean;
}

export interface OptionView {
  option: DesignOption;
  bom: Bom;
  savings: Savings;
  checks: EffectiveCheck[];
  blocked: boolean;
}

export interface Computed {
  consumption: Consumption;
  options: OptionView[];
  error?: string;
}

export function compute(p: ProjectState): Computed {
  const a = p.assumptions;
  const consumption = consumptionFromMonthlyKwh(p.monthlyKwh, a);
  const panel = PANELS.find((x) => x.id === p.panelId) ?? PANELS[0]!;
  const battery = BATTERIES.find((x) => x.id === p.batteryId) ?? BATTERIES[0]!;
  let options: DesignOption[];
  try {
    options = sizeOptions({
      consumption,
      surfaces: p.surfaces,
      panel,
      inverters: INVERTERS,
      battery,
      supplyPhase: p.supplyPhase,
      assumptions: a,
      avoidBrands: catalog.AVOID_BRANDS,
    });
  } catch (e) {
    return { consumption, options: [], error: e instanceof Error ? e.message : String(e) };
  }

  const views = options.map((option): OptionView => {
    const rows = option.arrays.flatMap((arr) => {
      const s = p.surfaces.find((x) => x.id === arr.surfaceId);
      return rowsFromArrays([arr], s?.panelsPerRow ?? 7);
    });
    const engineBom = buildBom({
      panel,
      inverter: option.inverter,
      battery,
      batteryCount: option.batteryCount,
      totalPanels: option.production.panels,
      strings: option.strings,
      rows,
      prices: catalog.PRICES,
      assumptions: a,
    });
    const lines = engineBom.lines.map((l) => {
      const e = p.bomEdits[`${option.label}:${l.itemId}`];
      if (!e) return l;
      return {
        ...l,
        qty: e.qty ?? l.qty,
        unitPricePhp: e.unitPricePhp !== undefined ? e.unitPricePhp : l.unitPricePhp,
        source: 'manual' as const,
      };
    });
    const bom = totalBom([...lines, ...(p.bomExtra[option.label] ?? [])]);
    const sv = savings({
      productionKwhPerDay: option.production.dailyKwh,
      dayLoadKwh: consumption.dayKwh,
      nightLoadKwh: consumption.nightKwh,
      batteryKwh: option.batteryKwh,
      installedCostPhp: bom.totalPhp,
      assumptions: a,
    });
    const checks = option.checks.map((c): EffectiveCheck => {
      const override = c.status === 'fail' ? p.overrides[`${option.label}:${c.code}`] : undefined;
      return { ...c, override, blocking: c.status === 'fail' && !override };
    });
    return { option, bom, savings: sv, checks, blocked: checks.some((c) => c.blocking) };
  });
  return { consumption, options: views };
}
