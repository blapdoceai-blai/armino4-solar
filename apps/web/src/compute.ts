import {
  billRecommendation,
  catalog,
  type BillRecommendation,
  computeProject,
  consumptionFromMonthlyKwh,
  type Bom,
  type ExtraBatteryPayback,
  type ProjectInput,
  type ProjectResult,
  type CheckResult,
  type Consumption,
  type DesignOption,
  type Savings,
  perOptionOf,
} from '@armino4/solar-engine';
import { equipment, type Equipment } from './equipment';
import { INVERTERS, OFFERS, type Override, type ProjectState } from './state';

export interface EffectiveCheck extends CheckResult {
  override?: Override;
  /** fail with no engineer override → blocks the quote. */
  blocking: boolean;
}

export interface OptionView {
  option: DesignOption;
  bom: Bom;
  savings: Savings;
  /** Doc 02 §6 payback of the last battery when the option has more than one (Best's 2nd battery). */
  extraBattery?: ExtraBatteryPayback;
  checks: EffectiveCheck[];
  blocked: boolean;
}

export interface Computed {
  /** The panel and battery used, with the recommendation they came from. */
  eq: Equipment;
  /** Step 1: panels the bill calls for on an ideal roof, before the surfaces limit it. */
  rec: BillRecommendation[];
  /** No surfaces entered yet: the options are sized on the ideal roof and cannot be saved or quoted. */
  preliminary: boolean;
  consumption: Consumption;
  options: OptionView[];
  error?: string;
}

/**
 * The engine input for this client's design, exactly as Sizing runs it (Good / Better / Best each with their own
 * equipment tier, Billy 2026-12-02). Also used by "Check the client's own equipment".
 */
export function designInput(p: ProjectState, compatibility: { inverterId: string; batteryId: string }[] = [], eq: Equipment = equipment(p, compatibility)): ProjectInput {
  return {
    planWithoutSurfaces: true,
    monthlyKwh: p.monthlyKwh,
    supplyPhase: p.supplyPhase,
    assumptions: p.assumptions,
    surfaces: p.surfaces,
    panel: eq.panel,
    battery: eq.battery,
    inverters: INVERTERS,
    inverterId: p.inverterId,
    prices: OFFERS,
    avoidBrands: catalog.AVOID_BRANDS,
    compatibility,
    bomEdits: p.bomEdits,
    bomExtra: p.bomExtra as ProjectInput['bomExtra'],
    perOption: perOptionOf(eq.tiers),
  };
}

export function compute(p: ProjectState, compatibility: { inverterId: string; batteryId: string }[] = []): Computed {
  const eq = equipment(p, compatibility);
  const { panel, battery } = eq;
  let r: ProjectResult;
  let rec: BillRecommendation[] = [];
  try {
    const perOption = perOptionOf(eq.tiers);
    const base = {
      monthlyKwh: p.monthlyKwh,
      supplyPhase: p.supplyPhase,
      assumptions: p.assumptions,
      panel,
      battery,
      inverters: INVERTERS,
      inverterId: p.inverterId,
      prices: OFFERS,
      avoidBrands: catalog.AVOID_BRANDS,
      compatibility,
      perOption,
    };
    rec = billRecommendation(base);
    r = computeProject(designInput(p, compatibility, eq));
  } catch (e) {
    return { eq, rec, preliminary: false, consumption: consumptionFromMonthlyKwh(p.monthlyKwh, p.assumptions), options: [], error: e instanceof Error ? e.message : String(e) };
  }
  const views = r.options.map(({ option, bom, savings, extraBattery }): OptionView => {
    const checks = option.checks.map((c): EffectiveCheck => {
      const override = c.status === 'fail' ? p.overrides[`${option.label}:${c.code}`] : undefined;
      return { ...c, override, blocking: c.status === 'fail' && !override };
    });
    return { option, bom, savings, extraBattery, checks, blocked: checks.some((c) => c.blocking) };
  });
  return { eq, rec, preliminary: !!r.preliminary, consumption: r.consumption, options: views };
}
