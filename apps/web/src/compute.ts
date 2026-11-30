import {
  catalog,
  computeProject,
  consumptionFromMonthlyKwh,
  type Bom,
  type ProjectInput,
  type ProjectResult,
  type CheckResult,
  type Consumption,
  type DesignOption,
  type Savings,
} from '@armino4/solar-engine';
import { equipment, type Equipment } from './equipment';
import { INVERTERS, type Override, type ProjectState } from './state';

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
  /** The panel and battery used, with the recommendation they came from. */
  eq: Equipment;
  consumption: Consumption;
  options: OptionView[];
  error?: string;
}

export function compute(p: ProjectState, compatibility: { inverterId: string; batteryId: string }[] = []): Computed {
  const eq = equipment(p, compatibility);
  const { panel, battery } = eq;
  let r: ProjectResult;
  try {
    r = computeProject({
      monthlyKwh: p.monthlyKwh,
      supplyPhase: p.supplyPhase,
      assumptions: p.assumptions,
      surfaces: p.surfaces,
      panel,
      battery,
      inverters: INVERTERS,
      inverterId: p.inverterId,
      prices: catalog.PRICES,
      avoidBrands: catalog.AVOID_BRANDS,
      compatibility,
      bomEdits: p.bomEdits,
      bomExtra: p.bomExtra as ProjectInput['bomExtra'],
    });
  } catch (e) {
    return { eq, consumption: consumptionFromMonthlyKwh(p.monthlyKwh, p.assumptions), options: [], error: e instanceof Error ? e.message : String(e) };
  }
  const views = r.options.map(({ option, bom, savings }): OptionView => {
    const checks = option.checks.map((c): EffectiveCheck => {
      const override = c.status === 'fail' ? p.overrides[`${option.label}:${c.code}`] : undefined;
      return { ...c, override, blocking: c.status === 'fail' && !override };
    });
    return { option, bom, savings, checks, blocked: checks.some((c) => c.blocking) };
  });
  return { eq, consumption: r.consumption, options: views };
}
